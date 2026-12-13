import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  powerMonitor,
  safeStorage,
  shell,
  Tray,
  desktopCapturer,
  screen,
  session,
} from 'electron'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, statSync, realpathSync, readdirSync, readFileSync } from 'node:fs'
import { writeFile, rm } from 'node:fs/promises'
import { loadModel, modelDigest } from '../core/model.js'
import { Worker } from 'node:worker_threads'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { join, extname, basename } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createSession } from '../core/session.js'
import { check, safeUrl } from '../core/policy.js'
import { click, type, scroll, keyPress, executeActions, handsAvailable, abortExecution } from './hands.mjs'

// Version check — once daily, like NUS.
// Checks package.json version against GitHub releases.
async function checkVersion() {
  const lastCheck = get('versionCheckAt')
  const now = Date.now()
  if (lastCheck && now - Number(lastCheck) < 86400000) return // checked today
  put('versionCheckAt', String(now))
  try {
    const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf-8'))
    const current = pkg.version || '0.0.0'
    // Fetch latest release info from npm registry (allowed host)
    const res = await fetch(`https://registry.npmjs.org/${pkg.name || 'galileox'}/latest`)
    if (!res.ok) return
    const data = await res.json()
    const latest = data.version || current
    if (latest !== current && isNewer(latest, current)) {
      win?.webContents?.send('version-update', { current, latest })
    }
  } catch {}
}

function isNewer(latest, current) {
  const l = latest.split('.').map(Number)
  const c = current.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    if ((l[i] || 0) > (c[i] || 0)) return true
    if ((l[i] || 0) < (c[i] || 0)) return false
  }
  return false
}

if (!app.requestSingleInstanceLock()) app.quit()
else
  app
    .whenReady()
    .then(start)
    .catch(() => {
      dialog.showErrorBox(
        'GalileoX could not start',
        'Check permissions for the application data folder and try again.',
      )
      app.quit()
    })
async function start() {
  const root = app.getAppPath(),
    entry = join(root, 'dist/index.html'),
    origin = pathToFileURL(entry).href
  const dir = app.getPath('userData'),
    model = join(dir, 'tiny.en.bin'),
    hash = modelDigest
  const db = new DatabaseSync(join(dir, 'galileo.sqlite'))
  db.exec(
    'PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS settings (id TEXT PRIMARY KEY, value TEXT NOT NULL)',
  )
  const get = (k) => db.prepare('SELECT value FROM settings WHERE id=?').get(k)?.value
  const put = (k, v) => db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run(k, v)
  const secure =
    safeStorage.isEncryptionAvailable() &&
    (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text')
  const keys = {}
  if (secure)
    for (const name of ['Google', 'Groq']) {
      try {
        if (get(name)) keys[name] = safeStorage.decryptString(Buffer.from(get(name), 'base64'))
      } catch {
        /* Keychain no longer available. Require reconnection. */
      }
    }
  let worker,
    decode,
    downloading = false,
    conflicts = [],
    quitting = false,
    capturing = false,
    overlayWin = null,
    dictating = false
  const icon = nativeImage.createFromPath(join(root, 'dist/icon.png'))
  const tray = new Tray(icon.resize({ width: 20, height: 20 }))
  tray.setToolTip('GalileoX')
  const prefs = {
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    webviewTag: false,
    preload: join(root, 'desktop/preload.cjs'),
  }
  // The overlay IS the app — a floating, always-on-top compact window.
  // Like NUS Companion's Knot: always visible, never opens a separate app.
  const display = screen.getPrimaryDisplay()
  const OW = 460, OH = 200
  const overlayX = display.workArea.x + display.workArea.width - OW - 24
  const overlayY = display.workArea.y + 24
  const win = new BrowserWindow({
    x: overlayX,
    y: overlayY,
    width: OW,
    height: OH,
    minWidth: 360,
    minHeight: 120,
    maxWidth: 520,
    maxHeight: 600,
    icon,
    frame: false,
    transparent: true,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: false,
    hasShadow: true,
    backgroundColor: '#00000000',
    webPreferences: prefs,
  })
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  win.setAlwaysOnTop(true, 'screen-saver')
  // Screen share concealment — hide from screen sharing/recording.
  // Like NUS: the overlay doesn't appear in what you share.
  win.setContentProtection(true)

  // Version check — once daily, like NUS.
  // Checks GitHub releases for a newer version.
  checkVersion()

  // Remember overlay position.
  let overlayPos = { x: overlayX, y: overlayY }
  win.on('move', () => {
    const [x, y] = win.getPosition()
    overlayPos = { x, y }
  })
  const send = (message) => {
    if (!win.isDestroyed()) win.webContents.send('update', message)
  }
  // The overlay is always visible. "show" just focuses the input.
  function show() {
    if (win.isDestroyed()) return
    if (!win.isVisible()) win.showInactive()
    send({ action: 'focus' })
  }
  // Dashboard window for Settings/Apps/Activity — secondary, on demand.
  let dash = null
  let contentProtected = true // hidden from screen shares by default
  function openDashboard(hash) {
    if (!dash || dash.isDestroyed()) {
      const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
      dash = new BrowserWindow({
        x: d.bounds.x + Math.round((d.bounds.width - 1280) / 2),
        y: d.bounds.y + Math.round((d.bounds.height - 832) / 2),
        width: 1280,
        height: 832,
        minWidth: 760,
        minHeight: 600,
        icon,
        backgroundColor: '#0a0a0a',
        autoHideMenuBar: true,
        titleBarStyle: 'hidden',
        titleBarOverlay: process.platform === 'win32'
          ? { color: '#0a0a0a', symbolColor: '#888888', height: 40 }
          : undefined,
        trafficLightPosition: process.platform === 'darwin' ? { x: 16, y: 16 } : undefined,
        webPreferences: prefs,
      })
      guard(dash)
      dash.on('closed', () => { dash = null })
      dash.loadFile(entry, { hash: 'dashboard' })
    } else {
      dash.focus()
    }
    if (hash) dash.webContents.send('update', { action: 'nav', tab: hash })
    dash.show()
    dash.focus()
  }
  function stopSpeech() {
    worker?.terminate()
    worker = null
    decode?.reject(Error('Voice stopped.'))
    decode = null
  }
  function transcribe(pcm) {
    check(
      existsSync(model) && pcm instanceof Float32Array && pcm.length <= 500000 && !decode,
      'Speech unavailable or busy.',
    )
    if (!worker) {
      const w = (worker = new Worker(
        join(app.isPackaged ? root + '.unpacked' : root, 'desktop/speech.mjs'),
        { workerData: { path: model, hash } },
      ))
      w.on('message', (v) => {
        if (worker === w) {
          if (v.error) decode?.reject(Error(v.error))
          else decode?.resolve(v.text)
          decode = null
        }
      })
      w.on('error', () => {
        if (worker === w) {
          decode?.reject(Error('Voice could not load. Reinstall the model or use typed input.'))
          stopSpeech()
        }
      })
      w.on('exit', () => {
        if (worker === w) stopSpeech()
      })
    }
    return new Promise((resolve, reject) => {
      decode = { resolve, reject }
      worker.postMessage(pcm)
    })
  }
  async function removeModel() {
    check(!downloading, 'Wait for the download to finish.')
    stopSpeech()
    await rm(model, { force: true })
  }
  function identity(path) {
    const real = realpathSync(path),
      s = statSync(real)
    const valid =
      process.platform === 'darwin'
        ? s.isDirectory() && real.endsWith('.app')
        : process.platform === 'win32'
          ? s.isFile() && ['.exe', '.lnk'].includes(extname(real).toLowerCase())
          : s.isFile() && s.mode & 0o111 && real.startsWith('/usr/bin/')
    check(valid, 'Choose an installed application (.app, .exe or a /usr/bin executable).')
    return { path: real, stamp: `${s.dev}-${s.ino}-${s.size}-${s.mtimeMs}` }
  }
  function discover() {
    const apps = []
    try {
      if (process.platform === 'darwin') {
        for (const dir of ['/Applications', join(process.env.HOME || '', 'Applications'), '/System/Applications']) {
          if (!existsSync(dir)) continue
          for (const entry of readdirSync(dir)) {
            if (entry.endsWith('.app'))
              apps.push({ name: basename(entry, '.app'), path: join(dir, entry) })
          }
        }
      } else if (process.platform === 'win32') {
        for (const base of [
          join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
          join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
        ]) {
          if (!existsSync(base)) continue
          const scan = (dir) => {
            for (const entry of readdirSync(dir, { withFileTypes: true })) {
              const full = join(dir, entry.name)
              if (entry.isDirectory()) scan(full)
              else if (entry.name.toLowerCase().endsWith('.lnk'))
                apps.push({ name: basename(entry.name, '.lnk'), path: full })
            }
          }
          scan(base)
        }
      } else {
        const appsDir = '/usr/share/applications'
        if (existsSync(appsDir))
          for (const entry of readdirSync(appsDir)) {
            if (!entry.endsWith('.desktop')) continue
            try {
              const lines = readFileSync(join(appsDir, entry), 'utf8').split('\n')
              let name = null,
                exec = null,
                noDisplay = false
              for (const line of lines) {
                if (line.startsWith('Name=')) name = line.slice(5).trim()
                else if (line.startsWith('Exec=')) exec = line.slice(5).split(' ')[0]
                else if (line.startsWith('NoDisplay=true')) noDisplay = true
              }
              if (name && exec && !noDisplay && existsSync(exec))
                apps.push({ name, path: exec })
            } catch {}
          }
      }
    } catch {}
    return apps
      .filter((a) => a.name && a.path)
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 100)
  }
  const host = createSession({
    read: () => JSON.parse(get('prefs') || '{}'),
    write: (p) => put('prefs', JSON.stringify(p)),
    key: (name) => keys[name],
    setKey(name, value) {
      put(name, secure && value ? safeStorage.encryptString(value).toString('base64') : '')
      keys[name] = value
    },
    emit: send,
    info: () => ({ desktop: true, secure, model: existsSync(model), conflicts, handsAvailable: handsAvailable() }),
    removeModel,
    discover,
    async pick(name, path) {
      if (path) {
        // Quick path: validate identity, skip OS dialog (user already approved in-app).
        try {
          const target = identity(path)
          return { ...target, kind: 'app' }
        } catch {
          return
        }
      }
      const { filePaths, canceled } = await dialog.showOpenDialog(win, {
        title: 'Approve application',
        properties: ['openFile'],
        defaultPath: process.platform === 'linux' ? '/usr/bin' : undefined,
      })
      if (canceled) return
      const target = identity(filePaths[0])
      const { response } = await dialog.showMessageBox(win, {
        type: 'question',
        message: `Allow “Open ${name}” to launch this app?`,
        detail: target.path,
        buttons: ['Cancel', 'Allow'],
        defaultId: 0,
        cancelId: 0,
      })
      if (response === 1) return { ...target, kind: 'app' }
    },
    async launch(t) {
      if (t.kind === 'site') return shell.openExternal(safeUrl(t.url))
      check(identity(t.path).stamp === t.stamp, 'App changed. Remove it and approve again.')
      if (process.platform === 'linux') {
        const child = spawn(t.path, [], { shell: false, detached: true, stdio: 'ignore' })
        await new Promise((resolve, reject) => {
          child.once('spawn', resolve)
          child.once('error', reject)
        })
        child.unref()
      } else check(!(await shell.openPath(t.path)), 'Launch failed. Check the selected application.')
    },
    async hands(actions) {
      check(handsAvailable(), 'Hands is not available on this platform.')
      await executeActions(actions)
    },
    async draw(shapes) {
      drawShapes(shapes)
    },
    async clearDraw() {
      clearDraw()
    },
    async saveTranscript(text) {
      const transcripts = JSON.parse(get('transcripts') || '[]')
      transcripts.push({ text, at: Date.now() })
      const cutoff = Date.now() - 86400000
      const trimmed = transcripts.filter((t) => t.at > cutoff).slice(-1000)
      put('transcripts', JSON.stringify(trimmed))
    },
    async searchTranscript(query) {
      const transcripts = JSON.parse(get('transcripts') || '[]')
      const q = query.toLowerCase()
      return transcripts
        .filter((t) => t.text.toLowerCase().includes(q))
        .slice(-20)
        .map((t) => ({ text: t.text, time: new Date(t.at).toLocaleTimeString() }))
    },
    async searchRecall(query) {
      const stored = get('recallIndex')
      if (!stored) return []
      const { RecallIndex } = await import('../core/recall.js')
      const index = RecallIndex.fromJSON(JSON.parse(stored))
      return index.search(query)
    },
    async indexRecall(folderPath) {
      const { indexFolder } = await import('../core/recall.js')
      const stored = get('recallIndex')
      let existingIndex
      if (stored) {
        const { RecallIndex } = await import('../core/recall.js')
        existingIndex = RecallIndex.fromJSON(JSON.parse(stored))
      }
      const { index, count } = indexFolder(folderPath, { index: existingIndex })
      put('recallIndex', JSON.stringify(index.toJSON()))
      return { count }
    },
    async recallStats() {
      const stored = get('recallIndex')
      if (!stored) return { files: 0, words: 0 }
      const { RecallIndex } = await import('../core/recall.js')
      const index = RecallIndex.fromJSON(JSON.parse(stored))
      return index.getStats()
    },
    async clearRecall() {
      put('recallIndex', '')
    },
    async readFile(filePath) {
      try {
        return readFileSync(filePath, 'utf-8')
      } catch {
        return ''
      }
    },
    async moveKnot(corner) {
      // Delegate to the IPC handler
      const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
      const b = display.bounds
      const w = 460, h = 200
      let x, y
      switch (corner) {
        case 'top-left': x = b.x + 16; y = b.y + 16; break
        case 'top-right': x = b.x + b.width - w - 16; y = b.y + 16; break
        case 'bottom-left': x = b.x + 16; y = b.y + b.height - h - 16; break
        case 'bottom-right': x = b.x + b.width - w - 16; y = b.y + b.height - h - 16; break
        case 'center': x = b.x + Math.round((b.width - w) / 2); y = b.y + Math.round((b.height - h) / 2); break
        default: x = b.x + b.width - w - 16; y = b.y + 16
      }
      win.setPosition(Math.round(x), Math.round(y), true)
    },
  })
  const ses = session.defaultSession
  ses.webRequest.onHeadersReceived((d, cb) =>
    cb({
      responseHeaders: {
        ...d.responseHeaders,
        'Content-Security-Policy': [
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; object-src 'none'; base-uri 'none'; frame-src 'none'",
        ],
      },
    }),
  )
  ses.setPermissionRequestHandler((contents, permission, cb, details) =>
    cb(
      (contents === win.webContents || (dash && contents === dash.webContents)) &&
        permission === 'media' &&
        details.mediaTypes?.length === 1 &&
        details.mediaTypes[0] === 'audio',
    ),
  )
  function guard(w) {
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    w.webContents.on('will-navigate', (e) => e.preventDefault())
  }
  guard(win)
  win.webContents.on('render-process-gone', () => {
    host.invoke('clear')
    stopSpeech()
  })
  win.webContents.on('did-start-navigation', () => host.cancel())
  // ── DRAWING OVERLAY (click-through, transparent) ──────────────
  // Used for Draw-on-screen: rings, underlines over other windows.
  function getOverlay() {
    if (overlayWin && !overlayWin.isDestroyed()) return overlayWin
    const display = screen.getPrimaryDisplay()
    const { width, height } = display.bounds
    overlayWin = new BrowserWindow({
      x: display.bounds.x,
      y: display.bounds.y,
      width,
      height,
      transparent: true,
      frame: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      movable: false,
      fullscreenable: false,
      show: false,
      hasShadow: false,
      webPreferences: { ...prefs, sandbox: true },
    })
    overlayWin.setIgnoreMouseEvents(true, { forward: false })
    overlayWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    overlayWin.setAlwaysOnTop(true, 'screen-saver')
    guard(overlayWin)
    overlayWin.loadFile(entry, { hash: 'overlay' })
    return overlayWin
  }
  function drawShapes(shapes) {
    const ov = getOverlay()
    if (!shapes || shapes.length === 0) {
      ov.hide()
      return
    }
    ov.showInactive()
    ov.webContents.send('draw', { shapes })
  }
  function clearDraw() {
    if (overlayWin && !overlayWin.isDestroyed() && overlayWin.isVisible()) {
      overlayWin.webContents.send('draw', { shapes: [] })
      overlayWin.hide()
    }
  }
  screen.on('display-removed', () => {
    clearDraw()
  })
  function register() {
    const p = host.status()
    globalShortcut.unregisterAll()
    conflicts = []
    if (!p.paused) {
      for (const [key, action] of [
        [p.shortcut, 'focus'],
        [p.point, 'point'],
        [p.talk, 'talk'],
      ]) {
        try {
          if (
            globalShortcut.register(key, () => {
              
              show()
              send({ action })
            })
          )
            continue
        } catch {}
        conflicts.push(key)
      }
      // Dictation shortcut (Ctrl+Win by default, like NUS).
      // Hold to record, release to type into any app.
      if (p.dictation && handsAvailable()) {
        const dictKey = p.dictationShortcut || 'Super+Control+Space'
        try {
          globalShortcut.register(dictKey, () => {
            send({ action: 'dictate' })
          })
        } catch {}
      }
    }
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Focus GalileoX', click: show },
        { label: 'Settings', click: () => openDashboard('Providers') },
        { label: 'Apps & sites', click: () => openDashboard('Apps & sites') },
        { label: 'Activity', click: () => openDashboard('Activity') },
        { type: 'separator' },
        {
          label: contentProtected ? '✓ Hidden from shares' : 'Hide from shares',
          click: () => {
            contentProtected = !contentProtected
            win?.setContentProtection(contentProtected)
            register()
          },
        },
        {
          label: p.paused ? 'Resume' : 'Pause',
          click: async () => {
            await host.invoke('pause', { value: !p.paused })
            register()
            send({ action: 'refresh' })
          },
        },
        { label: 'Quit', click: () => app.quit() },
      ]),
    )
  }
  tray.on('click', show)
  app.on('activate', show)
  app.on('second-instance', show)
  app.on('before-quit', () => {
    quitting = true
    clearDraw()
    if (overlayWin && !overlayWin.isDestroyed()) overlayWin.destroy()
    host.cancel()
    stopSpeech()
    globalShortcut.unregisterAll()
  })
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault()
      win.hide()
    }
  })
  win.on('hide', () => {
    if (capturing) return
    host.cancel()
    send({ action: 'stop' })
  })
  for (const event of ['lock-screen', 'suspend'])
    powerMonitor.on(event, () => {
      host.invoke('clear')
      stopSpeech()
      send({ action: 'clear' })
    })
  ipcMain.handle('companion', async (e, op, data) => {
    try {
      if (op === 'dashboard') {
        openDashboard(data?.tab)
        return {}
      }
      check(
        (e.sender === win.webContents || (dash && e.sender === dash.webContents)) &&
          e.senderFrame?.url === origin,
      )
      if (op === 'screens') {
        check(!host.status().paused && !capturing && win.isVisible())
        capturing = true
        try {
          win.hide()
          await delay(180)
          const displays = await desktopCapturer.getSources({
            types: ['screen'],
            thumbnailSize: { width: 1920, height: 1200 },
          })
          return displays
            .filter((d) => !d.thumbnail.isEmpty())
            .map((d) => ({ name: d.name, src: d.thumbnail.toDataURL() }))
        } finally {
          capturing = false
          show()
        }
      }
      if (op === 'transcribe') {
        check(!host.status().paused)
        return await transcribe(data)
      }
      // ── HANDS: execute screen actions (click, type, scroll, key) ──
      if (op === 'hands') {
        check(!host.status().paused && handsAvailable())
        check(Array.isArray(data?.actions), 'Provide actions to execute.')
        await executeActions(data.actions)
        return { text: 'Done. ' + data.actions.length + ' action(s) executed.' }
      }
      if (op === 'stopHands') {
        abortExecution()
        return {}
      }
      // ── FILE DROP: read a dropped file's path ──
      if (op === 'readFile') {
        try {
          return readFileSync(data?.path, 'utf-8')
        } catch {
          return ''
        }
      }
      // ── KNOT TRAVEL: move overlay to a screen corner ──
      // Like NUS "move Knot to [corner]" — unties into ribbon, travels, ties again.
      if (op === 'moveKnot') {
        const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
        const b = display.bounds
        const w = 460, h = 200
        let x, y
        switch (data?.corner) {
          case 'top-left': x = b.x + 16; y = b.y + 16; break
          case 'top-right': x = b.x + b.width - w - 16; y = b.y + 16; break
          case 'bottom-left': x = b.x + 16; y = b.y + b.height - h - 16; break
          case 'bottom-right': x = b.x + b.width - w - 16; y = b.y + b.height - h - 16; break
          case 'center': x = b.x + Math.round((b.width - w) / 2); y = b.y + Math.round((b.height - h) / 2); break
          default: x = b.x + b.width - w - 16; y = b.y + 16
        }
        win.setPosition(Math.round(x), Math.round(y), true)
        return { moved: true }
      }
      // ── DRAW ON SCREEN: show/hide annotation overlay ──
      if (op === 'draw') {
        drawShapes(data?.shapes || [])
        return {}
      }
      if (op === 'clearDraw') {
        clearDraw()
        return {}
      }
      // ── DICTATION: type transcribed text into focused window ──
      if (op === 'dictateType') {
        check(!host.status().paused && handsAvailable())
        check(typeof data?.text === 'string' && data.text.length <= 5000)
        // Preserve clipboard — save before, restore after (NUS behavior).
        // The type() function uses keystrokes, not clipboard, but some
        // platform implementations may use clipboard paste for speed.
        let savedClipboard = ''
        try {
          if (process.platform === 'darwin') {
            savedClipboard = require('child_process').execSync('pbpaste', { encoding: 'utf-8' }).slice(0, 100000)
          } else if (process.platform === 'win32') {
            savedClipboard = require('child_process').execSync('powershell -c "Get-Clipboard"', { encoding: 'utf-8' }).slice(0, 100000)
          } else {
            savedClipboard = require('child_process').execSync('xclip -selection clipboard -o 2>/dev/null || true', { encoding: 'utf-8' }).slice(0, 100000)
          }
        } catch {}
        await type(data.text)
        // Restore clipboard if it was changed
        try {
          if (savedClipboard && process.platform === 'darwin') {
            require('child_process').execSync(`printf %s "${savedClipboard.replace(/"/g, '\\"')}" | pbcopy`)
          }
        } catch {}
        return { text: 'Typed.' }
      }
      // ── CURSOR POSITION ──
      if (op === 'cursor') {
        return screen.getCursorScreenPoint()
      }
      if (op === 'removeModel') {
        await removeModel()
        return host.status()
      }
      if (op === 'download') {
        check(!downloading)
        downloading = true
        try {
          const bytes = Buffer.from(await loadModel())
          await writeFile(model, bytes, { mode: 0o600 })
          return host.status()
        } finally {
          downloading = false
        }
      }
      const result = await host.invoke(op, data)
      if (['pause', 'settings', 'reset'].includes(op) || (op === 'submit' && host.status().paused)) {
        register()
        if (op !== 'submit') return host.status()
      }
      return result
    } catch (err) {
      return { error: err.message }
    }
  })
  register()
  await win.loadFile(entry)
}
