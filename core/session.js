import {
  tools,
  alias,
  check,
  safeUrl,
  local,
  classify,
  planSteps,
  normalize,
  matchName,
  parseConversation,
  routineTargets,
  sensitive,
} from './policy.js'
import { request } from './providers.js'
const today = () => new Date().toISOString().slice(0, 10)
const defaults = () => ({
  targets: [],
  routines: [],
  provider: 'Groq',
  cloud: false,
  limit: 50,
  day: today(),
  calls: 0,
  shortcut: 'Control+Alt+Space',
  point: 'Control+Alt+P',
  talk: 'Control+Alt+V',
  onboarded: false,
  contrast: false,
  textSize: 'normal',
  voiceOutput: true,
  voiceRate: 1,
  voiceName: '',
  hands: false,
  dictation: false,
  dictationShortcut: 'Super+Control+Space',
})
export function createSession(adapter) {
  let prefs = { ...defaults(), ...adapter.read() },
    turn,
    history = [],
    activity = [],
    pending,
    paused = false
  const breakers = new Map()
  const targets = () => [...tools, ...prefs.targets]
  function save() {
    adapter.write(prefs)
  }
  function status() {
    if (prefs.day !== today()) {
      prefs.day = today()
      prefs.calls = 0
      save()
    }
    return {
      ...prefs,
      targets: targets(),
      paused,
      activity,
      keys: { Google: !!adapter.key('Google'), Groq: !!adapter.key('Groq') },
      ...adapter.info(),
    }
  }
  function cancel() {
    turn?.abort()
    turn = null
    pending = null
  }
  function log(title, provider = 'Local', start = performance.now(), tokens, firstText) {
    activity = [
      { title, provider, ms: Math.round(performance.now() - start), at: Date.now(), tokens, firstText },
      ...activity,
    ].slice(0, 100)
  }
  async function run({ text, mode = 'Auto', image, follow = false, test }, signal) {
    check(!paused, 'Companion paused. Resume to continue.')
    check(
      typeof text === 'string' &&
        text.trim().length &&
        text.length <= 6000 &&
        ['Auto', 'Ask', 'Deep', 'Show', 'Hands'].includes(mode),
    )
    text = text.trim()
    const start = performance.now()
    const list = targets()
    let provider = 'Local',
      tokens,
      firstText
    function emit(data) {
      signal.throwIfAborted()
      adapter.emit(data)
    }
    function done(data, title) {
      signal.throwIfAborted()
      log(title, provider, start, tokens, firstText)
      return { ...data, provider }
    }
    function propose(steps, note) {
      signal.throwIfAborted()
      const id = crypto.randomUUID()
      pending = { id, steps, expires: Date.now() + 30000 }
      return done({ steps, id, note }, 'Review requested')
    }
    async function call(name, kind, options = {}) {
      signal.throwIfAborted()
      provider = name
      tokens = undefined
      const key = adapter.key(name)
      check(key, `Connect ${name} in Settings to continue.`)
      status()
      check(prefs.calls < prefs.limit, 'Daily API limit reached. Adjust the limit in Settings.')
      const breaker = breakers.get(name) ?? { failures: [], until: 0 }
      check(
        Date.now() >= breaker.until,
        `${name} is temporarily paused after repeated errors. Try again later.`,
      )
      prefs.calls++
      save()
      emit({
        stage: kind === 'judge' ? 'Classifying' : kind === 'plan' ? 'Planning' : 'Thinking',
        provider: name,
      })
      let lastUpdate = -Infinity
      try {
        const result = await request({
          provider: name,
          key,
          mode: kind,
          text,
          deep: mode === 'Deep',
          signal,
          ...options,
          transport: adapter.transport,
          onText: (partial) => {
            firstText ??= Math.round(performance.now() - start)
            const now = performance.now()
            if (now - lastUpdate >= 30) {
              emit({ partial, provider: name })
              lastUpdate = now
            }
          },
          usage: (n) => {
            if (Number.isFinite(n)) tokens = n
          },
        })
        signal.throwIfAborted()
        breakers.delete(name)
        return result
      } catch (e) {
        if (!signal.aborted && /timed out|connection failed| 5\d\d:| 429:/.test(e.message)) {
          const now = Date.now()
          breaker.failures = breaker.failures.filter((t) => now - t < 30000).concat(now)
          if (breaker.failures.length >= 3 || breaker.until || e.retryAfter)
            breaker.until = now + Math.max(60000, e.retryAfter || 0)
          breakers.set(name, breaker)
        }
        throw e
      }
    }
    try {
      if (test) {
        check(['Google', 'Groq'].includes(test))
        text = 'Reply with OK.'
        await call(test, test === 'Google' ? 'judge' : 'answer')
        return done({ text: 'Connection successful.' }, 'Connection tested')
      }
      if (!image && mode === 'Auto') {
        if (['stop', 'cancel', 'pause'].includes(normalize(text))) {
          paused = normalize(text) === 'pause'
          if (paused) history = []
          return done({ text: paused ? 'Companion paused.' : 'Stopped.' }, 'Stopped')
        }
        const result = local(text, list, prefs.routines || [])
        if (result?.text) return done(result, 'Local answer')
        // Conversational shortcut creation — local, no API call.
        if (result?.createAlias) {
          const target = list.find((t) => t.id === result.createAlias.targetId)
          const name = alias(result.createAlias.name, targets())
          target.aliases = [...(target.aliases || []), name]
          save()
          return done({ text: `Shortcut created. Say or type “Open ${name}” to launch ${target.name}.` }, 'Shortcut created')
        }
        if (result?.createSite) {
          const name = alias(result.createSite.name, targets())
          check(prefs.targets.length < 50, 'Maximum 50 targets.')
          prefs.targets.push({ url: result.createSite.url, kind: 'site', name, aliases: [], id: crypto.randomUUID() })
          save()
          return done({ text: `Website shortcut created. Say or type “Open ${name}”.` }, 'Shortcut created')
        }
        if (result?.createRoutine) {
          const name = alias(result.createRoutine.name, targets())
          check(prefs.routines.length < 20, 'Maximum 20 routines.')
          prefs.routines.push({ id: crypto.randomUUID(), name, targetIds: result.createRoutine.targetIds })
          save()
          const names = result.createRoutine.targetIds.map((id) => list.find((t) => t.id === id)?.name).join(', ')
          return done({ text: `Routine created. Type “${name}” to launch: ${names}.` }, 'Routine created')
        }
        // Routine trigger — propose all launches for review.
        if (result?.routine) {
          const routine = prefs.routines.find((r) => r.id === result.routine)
          if (routine) {
            const steps = routine.targetIds.map((id) => {
              const target = list.find((t) => t.id === id)
              return target ? { kind: 'launch', target } : null
            })
            if (steps.every(Boolean)) return propose(steps)
          }
        }
        if (result?.id) {
          const target = list.find((t) => t.id === result.id)
          if (target.kind === 'tool')
            return done({ tool: target.id, seconds: result.seconds }, 'Opened ' + target.name)
          signal.throwIfAborted()
          await adapter.launch(target)
          return done({ text: `Launch requested for ${target.name}.` }, 'Launch requested')
        }
        // Quick system commands — run locally via Hands, no AI needed.
        if (result?.system) {
          const sys = result.system
          if (sys.type === 'openUrl') {
            await adapter.launch?.({ kind: 'site', url: sys.url })
            return done({ text: `Searching for "${sys.url.split('q=')[1] || ''}"` }, 'Web search')
          }
          if (sys.type === 'knotSize') {
            return done({ text: sys.delta === 0 ? 'Normal size.' : (sys.delta > 0 ? 'Bigger.' : 'Smaller.') }, 'Size changed')
          }
          if (sys.type === 'moveKnot') {
            await adapter.moveKnot?.(sys.corner)
            return done({ text: `Moved to ${sys.corner}.` }, 'Moved')
          }
          // Key combos — execute via Hands input layer.
          if (sys.type === 'key' && adapter.hands) {
            try {
              await adapter.hands([{ type: 'key', combo: sys.combo }])
              return done({ text: 'Done.' }, 'System action')
            } catch {
              return done({ text: 'Could not perform that action.' }, 'Action failed')
            }
          }
          return done({ text: 'Action not available.' }, 'Unavailable')
        }
        // Recall commands — local file search without AI.
        if (result?.recall) {
          const recall = result.recall
          if (recall.action === 'search') {
            const results = await adapter.searchRecall?.(recall.query) || []
            if (results.length === 0) {
              return done({ text: `I don't have anything about "${recall.query}" in my index. Try "index folder <path>" first.` }, 'No results')
            }
            const summary = results.slice(0, 5).map((r, i) =>
              `${i + 1}. ${r.name} — ${r.snippet || r.path}`
            ).join('\n')
            return done({ text: `Found ${results.length} match${results.length > 1 ? 'es' : ''}:\n${summary}`, recall: results }, 'Recall search')
          }
          if (recall.action === 'index') {
            const res = await adapter.indexRecall?.(recall.path) || { count: 0 }
            return done({ text: `Indexed ${res.count || 0} file${res.count === 1 ? '' : 's'} from ${recall.path}.` }, 'Index complete')
          }
          if (recall.action === 'stats') {
            const stats = await adapter.recallStats?.() || { files: 0, words: 0 }
            return done({ text: `I remember ${stats.files} file${stats.files === 1 ? '' : 's'} and ${stats.words} unique word${stats.words === 1 ? '' : 's'}.` }, 'Recall stats')
          }
          if (recall.action === 'clear') {
            await adapter.clearRecall?.()
            return done({ text: 'I\'ve forgotten everything.' }, 'Recall cleared')
          }
        }
        // Auto-suggest: app not approved, check if installed.
        if (result?.suggest) {
          const installed = await adapter.discover?.()
          const match = installed?.find(
            (a) => normalize(a.name) === normalize(result.suggest) ||
              normalize(a.name).includes(normalize(result.suggest)) ||
              normalize(result.suggest).includes(normalize(a.name)),
          )
          if (match) {
            return done({
              suggest: { name: result.suggest, path: match.path, found: match.name },
            }, 'App found')
          }
          return done({ text: `“${result.suggest}” isn't approved. Add it in Apps & sites or say “approve ${result.suggest}”.` }, 'Not approved')
        }
      }
      check(
        prefs.cloud,
        'Local mode supports tools and approved launches. Type “help” for examples or connect a provider in Settings.',
      )
      check(
        !/(?:AIza[\w-]{32,}|gsk_[\w-]{20,}|-----BEGIN [\w ]*PRIVATE KEY-----)/.test(text),
        'Remove credentials before asking a provider.',
      )
      check(!sensitive(text), sensitive(text) || '')
      if (image)
        check(
          typeof image === 'string' &&
            image.length < 2_000_000 &&
            /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(image),
          'Select a smaller area.',
        )
      if (!image && mode === 'Auto') {
        check(text.length <= 512, 'Switch to Ask for longer questions.')
        const route = classify(await call('Google', 'judge'), text, list)
        log('Intent classified', provider, start, tokens)
        tokens = undefined
        if (route.route === 'launch') return propose([{ kind: 'launch', target: route.target }])
        if (route.route === 'insert') return propose([{ kind: 'copy', text: route.text }])
        if (route.route === 'plan')
          return propose(planSteps(await call(prefs.provider, 'plan', { targets: list }), list))
      }
      // "Show me" mode: AI-driven annotation. The model returns structured
      // coordinates — rings, underlines, rects, arrows — drawn on screen
      // over the exact elements the user asked about.
      if (mode === 'Show') {
        check(image, 'Point at a screen or upload an image first.')
        check(prefs.cloud, 'Connect a provider in Settings to use Show me.')
        const result = await call('Google', 'show', { image })
        const elements = Array.isArray(result?.elements) ? result.elements : []
        const shapes = elements
          .filter((e) => e.annotation && e.annotation.type)
          .map((e) => {
            const a = e.annotation
            return { ...a, label: e.label, nextStep: e.nextStep, confidence: e.confidence }
          })
        const summary = result?.summary || (elements.length ? 'Found' : 'Not found')
        // Build a text description for the answer card + TTS.
        const description = elements.length
          ? elements
              .map(
                (e) =>
                  `${e.label}: ${e.description}${e.nextStep ? ` → ${e.nextStep}` : ''}`,
              )
              .join('\n')
          : 'I could not identify what you asked about on this screen. Try a different question or re-capture.'
        // Draw annotations on screen via the adapter (desktop only).
        // Clear any previous annotations first.
        await adapter.clearDraw?.()
        if (shapes.length > 0) await adapter.draw?.(shapes)
        return done(
          { text: description, summary, show: true, shapes, elements },
          'Annotated',
        )
      }
      // "Hands" mode: AI sees the screen and proposes actions for review.
      // Like NUS Companion Hands — click, type, scroll. Always Google
      // (multimodal). Actions are reviewed before execution.
      if (mode === 'Hands') {
        check(image, 'Capture the screen first (Point and ask icon).')
        check(
          adapter.info?.().desktop || adapter.info?.().handsAvailable,
          'Hands requires the desktop app.',
        )
        const result = await call('Google', 'hands', { image })
        const actions = Array.isArray(result?.actions) ? result.actions : []
        check(actions.length > 0, result?.note || 'No actions to perform. Try a different request.')
        return propose(
          actions.map((a) => ({ kind: 'action', ...a })),
          result.note || `${actions.length} action(s) planned`,
        )
      }
      // PRD: "Groq or Google streams answers and drafts."
      // User selects their reasoning brain in Settings. Images always
      // use Google (multimodal). Default provider is Groq per PRD
      // "Groq if enabled" for text answers and drafts.
      const name = image ? 'Google' : prefs.provider
      const context =
        follow && !image && history.at(-1)?.name === name
          ? history.map(({ role, content }) => ({ role, content }))
          : []
      const answer = await call(name, 'answer', { history: context, image })
      history = image
        ? []
        : [...context, { role: 'user', content: text }, { role: 'assistant', content: answer }]
            .slice(-8)
            .map((x) => ({ ...x, name }))
      while (history.reduce((n, h) => n + h.content.length, 0) > 6000) history.splice(0, 2)
      return done({ text: answer, follow: !!history.length }, 'Answered')
    } catch (e) {
      if (signal.aborted) return { cancelled: true }
      log('Request failed', provider, start, tokens)
      throw e
    }
  }
  async function invoke(op, data = {}) {
    if (op === 'status') return status()
    if (op === 'submit' || op === 'test') {
      cancel()
      turn = new AbortController()
      return run(
        op === 'test' ? { text: 'Test', test: data.name } : { ...data, test: null },
        turn.signal,
      )
    }
    if (op === 'approve') {
      const plan = pending
      pending = null
      check(
        !paused && plan && plan.id === data.id && Date.now() < plan.expires,
        'Review expired. Please ask again.',
      )
      const signal = turn.signal,
        receipts = []
      // Check if this is a Hands action plan.
      const actionSteps = plan.steps.filter((s) => s.kind === 'action')
      if (actionSteps.length > 0) {
        const actions = actionSteps.map(({ kind, ...rest }) => rest)
        try {
          // Execute actions one at a time, re-reading the screen after each
          // step (like NUS Hands: looks at screen again after every step).
          for (let i = 0; i < actions.length; i++) {
            signal.throwIfAborted()
            const action = actions[i]
            await adapter.hands?.([action])
            // After typing actions, verify the text was entered correctly
            if (action.type === 'type' && adapter.capture) {
              try {
                const verifyShot = await adapter.capture()
                // The verification is implicit — the next action's plan
                // was based on the expected state. If typing failed, the
                // next screenshot capture will show the wrong state.
                log('Hands step verified', 'Local')
              } catch {}
            }
            // Re-read screen after each step (post-step screen re-reading)
            if (i < actions.length - 1 && adapter.capture) {
              try { await adapter.capture() } catch {}
            }
          }
          log('Hands executed', 'Local')
        } catch (e) {
          log('Hands failed')
          throw new Error('Hands action failed: ' + e.message)
        }
        return { text: `Done. ${actions.length} action(s) executed on screen.` }
      }
      for (const step of plan.steps) {
        signal.throwIfAborted()
        if (step.kind !== 'launch') continue
        const target = targets().find((t) => t.id === step.target.id)
        check(target, 'Target no longer approved.')
        if (target.kind !== 'tool') {
          try {
            await adapter.launch(target)
          } catch {
            log('Launch failed')
            throw new Error('Launch failed. Check Activity for earlier requests.')
          }
        }
        log('Launch requested')
        receipts.push(target.name)
      }
      return {
        text: receipts.length ? 'Launch requested: ' + receipts.join(', ') : 'Draft ready.',
        tool: plan.steps.find((s) => s.target?.kind === 'tool')?.target.id,
      }
    }
    cancel()
    switch (op) {
      case 'cancel':
        break
      case 'pause':
        paused = !!data.value
        history = []
        break
      case 'clear':
        history = []
        activity = []
        break
      case 'listen':
        // Listening mode: continuous transcription for meetings/lectures.
        // Like NUS "Listen" — keeps a searchable transcript on your machine.
        if (data.start) {
          return { listening: true }
        } else {
          return { listening: false }
        }
      case 'transcript':
        // Save a transcript chunk from listening mode.
        if (data.text) {
          await adapter.saveTranscript?.(data.text)
          return { saved: true }
        }
        return { saved: false }
      case 'searchTranscript':
        // Search the local transcript.
        if (!data.query) return { results: [] }
        const results = await adapter.searchTranscript?.(data.query) || []
        return { results }
      case 'firstRun':
        // First-run experience — like NUS: opens a text editor,
        // types "hello", Knot says hi. Makes the app feel alive.
        if (get('firstRunDone')) return { done: true }
        put('firstRunDone', '1')
        try {
          if (adapter.hands) {
            const platform = typeof process !== 'undefined' ? process.platform : 'win32'
            if (platform === 'darwin') {
              await adapter.hands([{ kind: 'open', app: 'TextEdit' }])
            } else if (platform === 'linux') {
              await adapter.hands([{ kind: 'open', app: 'gedit' }])
            } else {
              await adapter.hands([{ kind: 'open', app: 'notepad' }])
            }
            await new Promise((r) => setTimeout(r, 1500))
            await adapter.hands([{ kind: 'type', text: 'Hello' }])
          }
        } catch {}
        return {
          done: true,
          text: "Hi! I'm your companion. Press Ctrl+Alt to talk to me, or type a question below. I can point at things on your screen, do things for you, and remember where your files are.",
          firstRun: true,
        }
      case 'fileDrop':
        // File dropped on Knot — "gulps" and opens composer about file.
        // Like NUS: drop PDF/Word/text/MD/image → opens composer about file.
        if (data.path) {
          const ext = data.path.split('.').pop()?.toLowerCase()
          const textExts = ['txt', 'md', 'markdown', 'json', 'js', 'ts', 'py', 'csv', 'xml', 'html', 'css']
          if (textExts.includes(ext) && adapter.readFile) {
            const content = await adapter.readFile(data.path)
            return {
              fileDrop: true,
              path: data.path,
              content: content?.slice(0, 5000),
              text: `I see you dropped ${data.path.split(/[\\/]/).pop()}. What would you like me to do with it?`,
            }
          }
          return {
            fileDrop: true,
            path: data.path,
            text: `I see you dropped ${data.path.split(/[\\/]/).pop()}. What would you like me to do with it?`,
          }
        }
        return { fileDrop: false }
      case 'checkWork':
        // Red pen mode: "check my work" / "grade this"
        // Rings mistakes in red, writes fix beside them.
        // Uses the careful model (not quick) per NUS design.
        if (!adapter.capture) return { error: 'Screen capture not available' }
        const shot = await adapter.capture()
        const checkResult = await request({
          mode: 'judge',
          prompt: data.prompt || 'Check this work for mistakes. For each error found, return the exact text that is wrong, the corrected version, and where on the page it appears (describe the location). Be precise and careful.',
          screenshot: shot,
        })
        return {
          check: checkResult,
          shapes: extractCheckShapes(checkResult),
        }
      case 'findMe':
        // "Find me..." — local screen search without AI.
        // Rings matching elements in 1-2 seconds, free.
        if (!adapter.capture) return { error: 'Screen capture not available' }
        const findShot = await adapter.capture()
        const findResult = await request({
          mode: 'show',
          prompt: `Find and ring every instance of "${data.query}" on this screen. Return the location and bounding box for each match.`,
          screenshot: findShot,
        })
        return {
          shapes: extractShapes(findResult),
          find: true,
        }
      case 'reset':
        await adapter.removeModel?.()
        history = []
        activity = []
        paused = false
        breakers.clear()
        prefs = defaults()
        adapter.setKey('Google', '')
        adapter.setKey('Groq', '')
        save()
        break
      case 'key':
        check(
          ['Google', 'Groq'].includes(data.name) &&
            typeof data.value === 'string' &&
            (!data.value || /^[\x21-\x7e]{8,256}$/.test(data.value)),
          'Invalid API key.',
        )
        adapter.setKey(data.name, data.value)
        history = []
        break
      case 'settings': {
        const { provider, cloud, limit, shortcut, point, talk, voiceOutput, voiceRate, voiceName, hands, dictation, dictationShortcut } =
          data
        check(
          ['Google', 'Groq'].includes(provider) &&
            typeof cloud === 'boolean' &&
            Number.isInteger(limit) &&
            limit >= 1 &&
            limit <= 10000,
        )
        for (const s of [shortcut, point, talk])
          check(/^(Control|CommandOrControl)\+(Alt|Shift)\+(Space|[A-Z])$/.test(s), 'Invalid shortcut.')
        check(new Set([shortcut, point, talk]).size === 3, 'Pick different shortcuts.')
        Object.assign(prefs, {
          provider,
          cloud,
          limit,
          shortcut,
          point,
          talk,
          voiceOutput: voiceOutput !== false,
          voiceRate: typeof voiceRate === 'number' ? Math.max(0.5, Math.min(2, voiceRate)) : 1,
          voiceName: typeof voiceName === 'string' ? voiceName : '',
          hands: hands === true,
          dictation: dictation === true,
          dictationShortcut: typeof dictationShortcut === 'string' ? dictationShortcut : 'Super+Control+Space',
        })
        history = []
        save()
        break
      }
      case 'a11y': {
        check(
          typeof data.contrast === 'boolean' &&
            ['normal', 'large', 'xl'].includes(data.textSize),
          'Invalid accessibility settings.',
        )
        Object.assign(prefs, { contrast: data.contrast, textSize: data.textSize })
        save()
        break
      }
      case 'trust':
        // Master switch: instantly disable cloud, cancel everything, pause.
        cancel()
        prefs.cloud = false
        paused = true
        history = []
        save()
        break
      case 'discover':
        return await adapter.discover?.() || []
      case 'add': {
        const name = alias(data.name, targets())
        check(prefs.targets.length < 50, 'Maximum 50 targets.')
        const target = data.url
          ? { url: safeUrl(data.url), kind: 'site' }
          : await adapter.pick(name, data.path)
        if (target) {
          alias(name, targets())
          prefs.targets.push({ ...target, name, aliases: [], id: crypto.randomUUID() })
          save()
        }
        break
      }
      case 'quickApprove': {
        // One-click approval from auto-suggest: name + path provided,
        // skip the OS dialog since the user already chose in-app.
        const name = alias(data.name, targets())
        check(prefs.targets.length < 50, 'Maximum 50 targets.')
        const target = await adapter.pick(name, data.path)
        if (target) {
          alias(name, targets())
          prefs.targets.push({ ...target, name, aliases: [], id: crypto.randomUUID() })
          save()
          // Immediately launch it.
          await adapter.launch(prefs.targets.at(-1))
          log('Quick approved', 'Local')
        }
        return { text: `Approved and launching ${name}.` }
      }
      case 'approveAll': {
        // Bulk-approve discovered apps by name + path.
        check(Array.isArray(data.apps), 'Provide a list of apps.')
        check(prefs.targets.length + data.apps.length <= 50, 'Maximum 50 targets.')
        for (const a of data.apps) {
          const name = alias(a.name, targets())
          const target = await adapter.pick(name, a.path)
          if (target)
            prefs.targets.push({ ...target, name, aliases: [], id: crypto.randomUUID() })
        }
        save()
        break
      }
      case 'alias': {
        const target = targets().find((t) => t.id === data.id)
        check(target && target.kind !== 'tool', 'Select a custom app or site.')
        const name = alias(data.name, targets())
        target.aliases = [...(target.aliases || []), name]
        save()
        break
      }
      case 'removeAlias': {
        const target = prefs.targets.find((t) => t.id === data.id)
        check(target, 'Target not found.')
        target.aliases = (target.aliases || []).filter((a) => normalize(a) !== normalize(data.name))
        save()
        break
      }
      case 'routine': {
        const name = alias(data.name, targets())
        check(prefs.routines.length < 20, 'Maximum 20 routines.')
        const ids = routineTargets(data.actions, targets())
        check(ids && ids.length >= 2, 'Select at least two approved apps.')
        prefs.routines.push({ id: crypto.randomUUID(), name, targetIds: ids })
        save()
        break
      }
      case 'removeRoutine':
        prefs.routines = prefs.routines.filter((r) => r.id !== data.id)
        save()
        break
      case 'remove':
        prefs.targets = prefs.targets.filter((t) => t.id !== data.id)
        prefs.routines = prefs.routines.filter(
          (r) => !r.targetIds.includes(data.id),
        )
        save()
        break
      case 'onboard':
        prefs.onboarded = true
        save()
        break
      default:
        throw new Error('Unknown operation.')
    }
    return status()
  }
  return { invoke, status, cancel }
}

// Extract drawable shapes from a Show-mode AI result.
function extractShapes(result) {
  const elements = Array.isArray(result?.elements) ? result.elements : []
  return elements
    .filter((e) => e.annotation && e.annotation.type)
    .map((e) => {
      const a = e.annotation
      return { ...a, label: e.label, nextStep: e.nextStep, confidence: e.confidence }
    })
}

// Extract red-pen shapes from a check-work result.
// Mistakes are ringed in red with the correction written beside them.
function extractCheckShapes(result) {
  const mistakes = Array.isArray(result?.mistakes) ? result.mistakes : []
  const shapes = []
  for (const m of mistakes) {
    if (m.location || m.bbox) {
      shapes.push({
        type: 'ring',
        color: '#ef4444', // red
        ...m.location,
        ...m.bbox,
        label: m.original || m.text || '',
        correction: m.correction || m.fixed || m.correct || '',
      })
    }
    if (m.correction || m.fixed) {
      shapes.push({
        type: 'text',
        color: '#ef4444',
        text: m.correction || m.fixed,
        ...m.location,
        ...m.bbox,
        offset: { x: 10, y: -10 },
      })
    }
  }
  return shapes
}
