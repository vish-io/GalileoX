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
import { click, type, scroll, keyPress, executeActions, handsAvailable } from './hands.mjs'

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
    widget,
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
  const win = new BrowserWindow({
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
  let autoCollapseTimer = null
  const send = (message) => {
    if (!win.isDestroyed()) win.webContents.send('update', message)
  }
  function show() {
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
    widget?.hide()
  }
  function showAtCursor() {
    const cursor = screen.getCursorScreenPoint()
    const display = screen.getDisplayNearestPoint(cursor)
    const area = display.workArea
    const [w, h] = win.getSize()
    let x = cursor.x - Math.round(w / 2)
    let y = cursor.y - 40
    if (x < area.x + 8) x = area.x + 8
    if (x + w > area.x + area.width - 8) x = area.x + area.width - w - 8
    if (y + h > area.y + area.height - 8) y = area.y + area.height - h - 8
    if (y < area.y + 8) y = area.y + 8
    win.setPosition(x, y, false)
    show()
  }
  function scheduleCollapse(ms = 1500) {
    clearTimeout(autoCollapseTimer)
    autoCollapseTimer = setTimeout(() => {
      if (!win.isDestroyed() && win.isVisible()) collapse()
    }, ms)
  }
  function cancelCollapse() {
    clearTimeout(autoCollapseTimer)
    autoCollapseTimer = null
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
      contents === win.webContents &&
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
  function collapse() {
    if (!widget) {
      const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
      widget = new BrowserWindow({
        x: area.x + area.width - 96,
        y: area.y + area.height - 106,
        width: 76,
        height: 76,
        frame: false,
        alwaysOnTop: true,
        transparent: true,
        skipTaskbar: true,
        resizable: false,
        show: false,
        webPreferences: prefs,
      })
      guard(widget)
      widget.on('close', (e) => {
        if (!quitting) {
          e.preventDefault()
          show()
        }
      })
      widget.loadFile(entry, { hash: 'widget' })
    }
    win.hide()
    const [x, y] = widget.getPosition()
    if (
      !screen
        .getAllDisplays()
        .some(
          ({ workArea: a }) =>
            x >= a.x && y >= a.y && x + 76 <= a.x + a.width && y + 76 <= a.y + a.height,
        )
    ) {
      const a = screen.getPrimaryDisplay().workArea
      widget.setPosition(a.x + a.width - 96, a.y + a.height - 106)
    }
    widget.showInactive()
  }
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
    if (widget?.isVisible()) collapse()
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
              cancelCollapse()
              showAtCursor()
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
        { label: 'Show GalileoX', click: show },
        { label: 'Floating orb', click: collapse },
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
  tray.on('click', showAtCursor)
  app.on('activate', show)
  app.on('second-instance', showAtCursor)
  app.on('before-quit', () => {
    quitting = true
    cancelCollapse()
    host.cancel()
    stopSpeech()
    globalShortcut.unregisterAll()
  })
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault()
      collapse()
    }
  })
  win.on('hide', () => {
    if (capturing) return
    cancelCollapse()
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
      if (widget && e.sender === widget.webContents && op === 'show') {
        cancelCollapse()
        const [wx, wy] = widget.getPosition()
        const area = screen.getDisplayNearestPoint({ x: wx, y: wy }).workArea
        const [w] = win.getSize()
        let x = wx - Math.round(w / 2) + 38
        x = Math.max(area.x + 8, Math.min(x, area.x + area.width - w - 8))
        win.setPosition(x, wy - 560 - 8, false)
        show()
        return {}
      }
      check(e.sender === win.webContents && e.senderFrame?.url === origin)
      if (op === 'collapse') {
        collapse()
        return {}
      }
      if (op === 'autoCollapse') {
        scheduleCollapse(data?.ms || 1500)
        return {}
      }
      if (op === 'cancelCollapse') {
        cancelCollapse()
        return {}
      }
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
        // Safety: never execute actions on password/secure fields.
        await executeActions(data.actions)
        return { text: 'Done. ' + data.actions.length + ' action(s) executed.' }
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
        await type(data.text)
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
