export const tools = [
  { id: 'calculator', name: 'Calculator', aliases: ['calc'] },
  { id: 'note', name: 'Quick note', aliases: ['notes', 'notepad'] },
  { id: 'timer', name: 'Timer', aliases: ['countdown'] },
].map((t) => ({ ...t, kind: 'tool' }))
export const normalize = (s) => s.trim().toLowerCase().replace(/ +/g, ' ')
export function check(ok, msg = 'Invalid request. Please try again.') {
  if (!ok) throw new Error(msg)
}
// Detect content that should not be sent to a provider.
// Returns a human-readable warning, or null if the text looks safe.
export function sensitive(text) {
  const t = text.toLowerCase()
  const patterns = [
    { re: /\bpassword\b|\bpasswd\b|\bpwd\b/i, msg: 'This text mentions a password.' },
    { re: /\bcredit card\b|\bcard number\b|\bcvv\b|\b\d{4}[- ]?\d{4}[- ]?\d{4}[- ]?\d{4}\b/i, msg: 'This text may contain card details.' },
    { re: /\bssn\b|\bsocial security\b|\b\d{3}-?\d{2}-?\d{4}\b/i, msg: 'This text may contain a Social Security number.' },
    { re: /\bpin\b\s*[:=]|\bsecret\b\s*[:=]/i, msg: 'This text may contain a secret code.' },
    { re: /\baccount number\b|\brouting\b/i, msg: 'This text may contain banking details.' },
  ]
  for (const p of patterns) if (p.re.test(t)) return p.msg
  return null
}
// Damerau-Levenshtein distance for typo-tolerant matching.
export function distance(a, b) {
  if (a === b) return 0
  const la = a.length,
    lb = b.length
  if (!la) return lb
  if (!lb) return la
  const prev = Array.from({ length: lb + 1 }, (_, i) => i)
  const curr = new Array(lb + 1)
  for (let i = 1; i <= la; i++) {
    curr[0] = i
    let swapped = false
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        curr[j] = Math.min(curr[j], prev[j - 2] + 1)
    }
    for (let j = 0; j <= lb; j++) prev[j] = curr[j]
  }
  return prev[lb]
}
// Match a spoken or typed name against a target's name and aliases.
// Exact match always wins. Fuzzy matching only corrects single-character
// typos for names of five or more characters — never a prefix or substring.
export function matchName(name, targets) {
  const n = normalize(name)
  for (const t of targets) {
    if (normalize(t.name) === n) return t
    if (t.aliases?.some((a) => normalize(a) === n)) return t
  }
  for (const t of targets) {
    const names = [normalize(t.name), ...(t.aliases || []).map(normalize)]
    for (const nm of names) {
      if (nm.length >= 7 && Math.abs(nm.length - n.length) <= 2 && distance(n, nm) <= 2) return t
      if (nm.length >= 5 && nm.length < 7 && Math.abs(nm.length - n.length) <= 1 && distance(n, nm) === 1)
        return t
    }
  }
}
export function alias(name, targets) {
  check(
    typeof name === 'string' &&
      /^[a-z][a-z0-9 -]{0,31}$/i.test(name) &&
      !/\b(and|then|or|not|cancel|stop|if|but|don't|please|instead|actually|open|when|remember)\b/i.test(
        name,
      ),
    'Use a short, simple app name with no command words.',
  )
  const n = normalize(name)
  check(
    !targets.some((t) => normalize(t.name) === n || t.aliases?.some((a) => normalize(a) === n)),
    'That name is already in use.',
  )
  return name.trim()
}
export function safeUrl(value) {
  const url = new URL(value)
  check(
    url.protocol === 'https:' && !url.username && !url.password && url.href.length <= 2048,
    'Use an HTTPS address without embedded credentials.',
  )
  return url.href
}
// Parse conversational shortcut-creation requests.
// "when I say music, open spotify" → alias
// "when I say start coding, open vs code, github and spotify" → routine
// "remember that classroom is https://classroom.google.com" → site
export function parseConversation(command) {
  let m = command.match(/^when(?:ever)? i say (.+?),?\s+open (.+?)(?: for me| please)?[?.!]?$/)
  if (m) {
    const actions = m[2].split(/,\s*|\s+and\s+/).map((s) => s.trim()).filter(Boolean)
    if (actions.length > 1) return { kind: 'routine', name: m[1], actions }
    return { kind: 'alias', name: m[1], target: m[2] }
  }
  m = command.match(/^remember(?: that)? (.+?) is (https:\/\/\S+?)[?.!]?$/)
  if (m) {
    try {
      return { kind: 'site', name: m[1], url: safeUrl(m[2]) }
    } catch {
      return null
    }
  }
}
export function local(text, targets, routines = []) {
  const command = normalize(text)
  if (command === 'help')
    return {
      text: 'Try “Open calculator”, “Open quick note”, “Start a 5 minute timer”, “What time is it?” or “12 * (8 + 3)”. Say “When I say music, open Spotify” to create a shortcut.',
    }
  if (/^(what(?: time is it|’s the time|'s the time)|time)\??$/.test(command))
    return { text: new Date().toLocaleTimeString() }
  if (/^(what(?:’s|'s| is) (?:the |today.s )?date|date)\??$/.test(command))
    return { text: new Date().toLocaleDateString(undefined, { dateStyle: 'full' }) }
  if (/^[\d.()+*/ -]+$/.test(command) && /\d/.test(command)) return { text: String(calculate(command)) }
  const timer = command.match(
    /^(?:start|set) (?:a |timer for )?(\d{1,4}) (second|minute|hour)s?(?: timer)?$/,
  )
  if (timer) {
    const seconds = Number(timer[1]) * { second: 1, minute: 60, hour: 3600 }[timer[2]]
    check(seconds > 0 && seconds <= 86400, 'Choose a duration between 1 second and 24 hours.')
    return { id: 'timer', seconds }
  }
  // Routine trigger — exact name match only.
  const routine = routines.find((r) => normalize(r.name) === command)
  if (routine) return { routine: routine.id }
  // Conversational shortcut creation.
  const conv = parseConversation(command)
  if (conv) {
    if (conv.kind === 'alias') {
      const target = matchName(conv.target, targets)
      if (target) return { createAlias: { name: conv.name, targetId: target.id } }
    } else if (conv.kind === 'site') {
      return { createSite: { name: conv.name, url: conv.url } }
    } else if (conv.kind === 'routine') {
      const ids = routineTargets(conv.actions, targets)
      if (ids) return { createRoutine: { name: conv.name, targetIds: ids } }
    }
  }
  if (command.startsWith('open ')) {
    const target = matchName(command.slice(5), targets)
    if (target) return { id: target.id }
    // Not approved — suggest only for clean common app names.
    // Don't suggest for compound phrases, negations, or conjunctions.
    const name = command.slice(5)
    if (
      isCommonApp(name) &&
      !/\b(and|then|or|not|if|but|don't|please|actually|instead)\b/i.test(name)
    )
      return { suggest: name.trim() }
  }
  // ── Quick system commands (like NUS reflex commands) ──────────
  // These run instantly without AI, via the Hands input layer.
  const sysMatch = matchSystemCommand(command)
  if (sysMatch) return sysMatch
  // ── Recall commands — local file search without AI ────────────
  const recallMatch = matchRecallCommand(command)
  if (recallMatch) return recallMatch
}
// ── Quick system commands — run locally without AI ──────────────
// Like NUS reflex commands: "new tab", "close tab", "volume up",
// "screenshot", "snap left", "minimize", "maximize", etc.
export function matchSystemCommand(command) {
  const c = command
  // Tab management
  if (/^(new tab|open a new tab)$/i.test(c)) return { system: { type: 'key', combo: 'ctrl+t' } }
  if (/^(close tab|close the tab)$/i.test(c)) return { system: { type: 'key', combo: 'ctrl+w' } }
  if (/^(next tab|switch tab)$/i.test(c)) return { system: { type: 'key', combo: 'ctrl+tab' } }
  if (/^(previous tab|prev tab|back tab)$/i.test(c)) return { system: { type: 'key', combo: 'ctrl+shift+tab' } }
  if (/^(reopen tab|reopen closed tab)$/i.test(c)) return { system: { type: 'key', combo: 'ctrl+shift+t' } }
  // Window management
  if (/^(close window|close)$/i.test(c)) return { system: { type: 'key', combo: 'alt+f4' } }
  if (/^(minimize|minimize window)$/i.test(c)) return { system: { type: 'key', combo: 'win+down' } }
  if (/^(maximize|maximize window|fullscreen)$/i.test(c)) return { system: { type: 'key', combo: 'win+up' } }
  if (/^(snap left|snap left|tile left)$/i.test(c)) return { system: { type: 'key', combo: 'win+left' } }
  if (/^(snap right|tile right)$/i.test(c)) return { system: { type: 'key', combo: 'win+right' } }
  if (/^(snap top|tile top)$/i.test(c)) return { system: { type: 'key', combo: 'win+up' } }
  if (/^(snap bottom|tile bottom)$/i.test(c)) return { system: { type: 'key', combo: 'win+down' } }
  if (/^(switch window|switch app|alt tab)$/i.test(c)) return { system: { type: 'key', combo: 'alt+tab' } }
  if (/^(show desktop|hide all)$/i.test(c)) return { system: { type: 'key', combo: 'win+d' } }
  // Volume
  if (/^(volume up|turn it up|louder)$/i.test(c)) return { system: { type: 'key', combo: 'volume_up' } }
  if (/^(volume down|turn it down|quieter)$/i.test(c)) return { system: { type: 'key', combo: 'volume_down' } }
  if (/^(mute|unmute|toggle mute)$/i.test(c)) return { system: { type: 'key', combo: 'volume_mute' } }
  // Media
  if (/^(play|pause|play pause)$/i.test(c)) return { system: { type: 'key', combo: 'media_play_pause' } }
  if (/^(next track|next song|skip)$/i.test(c)) return { system: { type: 'key', combo: 'media_next' } }
  if (/^(previous track|prev song|back track)$/i.test(c)) return { system: { type: 'key', combo: 'media_prev' } }
  // Screenshot
  if (/^(screenshot|take a screenshot|capture screen)$/i.test(c)) return { system: { type: 'key', combo: 'print_screen' } }
  // Copy/paste/select
  if (/^(copy|copy that)$/i.test(c)) return { system: { type: 'key', combo: 'ctrl+c' } }
  if (/^(paste|paste that)$/i.test(c)) return { system: { type: 'key', combo: 'ctrl+v' } }
  if (/^(select all|select everything)$/i.test(c)) return { system: { type: 'key', combo: 'ctrl+a' } }
  if (/^(undo)$/i.test(c)) return { system: { type: 'key', combo: 'ctrl+z' } }
  if (/^(redo)$/i.test(c)) return { system: { type: 'key', combo: 'ctrl+y' } }
  if (/^(save|save it)$/i.test(c)) return { system: { type: 'key', combo: 'ctrl+s' } }
  if (/^(find|search here|find in page)$/i.test(c)) return { system: { type: 'key', combo: 'ctrl+f' } }
  // Browser
  if (/^(go back|back|previous page)$/i.test(c)) return { system: { type: 'key', combo: 'alt+left' } }
  if (/^(go forward|forward|next page)$/i.test(c)) return { system: { type: 'key', combo: 'alt+right' } }
  if (/^(reload|refresh|reload page)$/i.test(c)) return { system: { type: 'key', combo: 'ctrl+r' } }
  if (/^(new window|open new window)$/i.test(c)) return { system: { type: 'key', combo: 'ctrl+n' } }
  if (/^(incognito|private window|new incognito)$/i.test(c)) return { system: { type: 'key', combo: 'ctrl+shift+n' } }
  // Search the web
  const webSearch = c.match(/^(?:search for|search|google|look up) (.+)$/i)
  if (webSearch)
    return {
      system: {
        type: 'openUrl',
        url: `https://www.google.com/search?q=${encodeURIComponent(webSearch[1])}`,
      },
    }
  // Lock screen
  if (/^(lock|lock screen|lock computer)$/i.test(c)) return { system: { type: 'key', combo: 'win+l' } }
  // Knot size commands (like NUS "make yourself smaller/bigger")
  if (/^(make yourself smaller|smaller)$/i.test(c)) return { system: { type: 'knotSize', delta: -8 } }
  if (/^(make yourself bigger|bigger)$/i.test(c)) return { system: { type: 'knotSize', delta: 8 } }
  if (/^(normal size|reset size)$/i.test(c)) return { system: { type: 'knotSize', delta: 0 } }
  // Knot travel — "move to corner"
  const moveMatch = c.match(/^move (?:to )?(top-left|top right|top-right|bottom-left|bottom right|bottom-right|center|centre)$/i)
  if (moveMatch) {
    let corner = moveMatch[1].toLowerCase().replace(' ', '-')
    if (corner === 'centre') corner = 'center'
    return { system: { type: 'moveKnot', corner } }
  }
  if (/^(move to corner|go to corner)$/i.test(c)) return { system: { type: 'moveKnot', corner: 'top-right' } }
  return null
}

// ── Recall commands — "where did I put", "find file", "search files" ──
// These search the local index without calling any AI.
export function matchRecallCommand(command) {
  const c = command.trim()
  // "where did I put X" / "where is X" / "find file X"
  const whereMatch = c.match(/^(?:where did i put|where is|where's|find file|find the file|recall) (.+)$/i)
  if (whereMatch) return { recall: { action: 'search', query: whereMatch[1] } }
  // "index folder" / "index this folder" / "remember folder"
  const indexMatch = c.match(/^(?:index|remember|ingest) (?:folder|directory|dir) (.+)$/i)
  if (indexMatch) return { recall: { action: 'index', path: indexMatch[1] } }
  // "what do you remember" / "recall stats"
  if (/^(what do you remember|recall stats|recall status|how much do you know)$/i.test(c))
    return { recall: { action: 'stats' } }
  // "forget everything" / "clear recall"
  if (/^(forget everything|clear recall|clear memory|forget all)$/i.test(c))
    return { recall: { action: 'clear' } }
  return null
}

export function routineTargets(actions, targets) {
  const ids = []
  for (const action of actions) {
    const target = matchName(action, targets)
    if (!target) return null
    check(!ids.includes(target.id), `“${action}” is listed twice.`)
    ids.push(target.id)
  }
  check(ids.length <= 5, 'Routines support up to 5 apps.')
  return ids
}
// Common apps that users are most likely to have installed.
// Used for auto-suggest: when the user types "open chrome" and it's not
// approved, we check if it's installed and offer one-click approval.
export const commonApps = [
  // Browsers
  'chrome', 'google chrome', 'firefox', 'edge', 'microsoft edge', 'brave',
  'opera', 'safari', 'arc', 'vivaldi',
  // Communication
  'slack', 'discord', 'telegram', 'whatsapp', 'zoom', 'teams', 'microsoft teams',
  'skype', 'signal', 'thunderbird', 'outlook', 'mail',
  // Development
  'vs code', 'visual studio code', 'code', 'terminal', 'command prompt',
  'powershell', 'git', 'github', 'github desktop', 'intellij', 'pycharm',
  'android studio', 'xcode', 'sublime text', 'vim', 'neovim',
  // Media
  'spotify', 'vlc', 'obs', 'youtube', 'netflix',
  // Productivity
  'notion', 'obsidian', 'evernote', 'oneNote', 'word', 'excel', 'powerpoint',
  'google docs', 'google sheets', 'google slides', 'figma', 'canva',
  // Utilities
  'calculator', 'notepad', 'textedit', 'files', 'explorer', 'finder',
  'settings', 'system settings', 'control panel', 'task manager',
  'activity monitor', 'screenshot',
]
// Check if a name matches a common app (by normalized name or alias).
export function isCommonApp(name) {
  const n = normalize(name)
  return commonApps.some((a) => normalize(a) === n)
}
// Small arithmetic grammar. Never evaluate JavaScript from a command.
export function calculate(value) {
  const s = value.trim(),
    error = 'Enter a valid expression using +, −, *, / and parentheses.'
  check(s.length <= 200, error)
  let i = 0
  function peek() {
    while (s[i] === ' ') i++
    return s[i]
  }
  function atom() {
    if (peek() === '-') {
      i++
      return -atom()
    }
    if (peek() === '(') {
      i++
      const n = sum()
      check(peek() === ')', error)
      i++
      return n
    }
    const n = /^(?:\d+\.?\d*|\.\d+)/.exec(s.slice(i))
    check(n, error)
    i += n[0].length
    return Number(n[0])
  }
  function product() {
    let n = atom()
    while (['*', '/'].includes(peek())) n = s[i++] === '*' ? n * atom() : n / atom()
    return n
  }
  function sum() {
    let n = product()
    while (['+', '-'].includes(peek())) n = s[i++] === '+' ? n + product() : n - product()
    return n
  }
  const n = sum()
  check(!peek() && Number.isFinite(n), error)
  return Number(n.toPrecision(14))
}
export function classify(data, text, targets) {
  const route = data?.answers?.route,
    direct = data?.answers?.direct
  const labels = ['launch', 'insert', 'answer', 'plan', 'other']
  const p = route?.probabilities,
    valid = (n) => Number.isFinite(n) && n >= 0 && n <= 1
  const error = 'Invalid Decision response. Nothing was run.'
  check(
    route?.type === 'choice' &&
      direct?.type === 'noul' &&
      valid(direct.noul) &&
      p &&
      Object.keys(p).length === 5 &&
      labels.every((k) => valid(p[k])),
    error,
  )
  const sorted = labels.sort((a, b) => p[b] - p[a]),
    top = sorted[0],
    score = p[top]
  check(
    Math.abs(labels.reduce((sum, k) => sum + p[k], 0) - 1) < 0.001 &&
      top === route.choice &&
      valid(route.confidence) &&
      Math.abs(score - route.confidence) < 0.001,
    error,
  )
  if (['answer', 'plan'].includes(top) && score >= 0.8 && direct.noul < 0.5) return { route: top }
  if (score >= 0.95 && score - p[sorted[1]] >= 0.3 && direct.noul >= 0.97) {
    if (top === 'launch') {
      const match = normalize(text).match(
        /^(?:(?:could|would|can) you )?(?:please )?(?:open|launch|bring up|start) (.+?)(?: for me| please)?[?.!]?$/,
      )
      const target = matchName(match?.[1], targets)
      if (target) return { route: 'launch', target }
    }
    if (top === 'insert' && /^type: [^\r\n]+$/i.test(text))
      return { route: 'insert', text: text.slice(6) }
  }
  throw new Error(
    'Please clarify. Try “Open” followed by an exact app name, or switch to Ask for a read-only answer.',
  )
}
const clean = (s) =>
  typeof s === 'string' &&
  s.trim() &&
  s.length <= 2000 &&
  !/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s)
export function planSteps(plan, targets) {
  const error = 'Unsupported plan. No actions taken.'
  check(
    plan?.version === 1 &&
      Object.keys(plan).length === 2 &&
      Array.isArray(plan.steps) &&
      plan.steps.length > 0 &&
      plan.steps.length <= 3,
    error,
  )
  const launches = new Set()
  let tool = false
  return plan.steps.map((s, i) => {
    check(s && Object.keys(s).length === 2, error)
    switch (s.kind) {
      case 'launch': {
        const target = targets.find((t) => t.id === s.target_id)
        check(target && !launches.has(target.id), error)
        launches.add(target.id)
        if (target.kind === 'tool') {
          check(!tool, error)
          tool = true
        }
        return { kind: 'launch', target }
      }
      case 'draft':
        check(clean(s.text), error)
        return s
      case 'manual':
        check(clean(s.instruction) && i === plan.steps.length - 1, error)
        return s
      case 'insert':
        check(
          Number.isInteger(s.draft_index) &&
            s.draft_index >= 0 &&
            s.draft_index < i &&
            plan.steps[s.draft_index].kind === 'draft',
          error,
        )
        return { kind: 'copy', text: plan.steps[s.draft_index].text }
      default:
        throw new Error(error)
    }
  })
}
