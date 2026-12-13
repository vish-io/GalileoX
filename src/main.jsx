import React, { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  AudioLines,
  History,
  LayoutGrid,
  Settings as Gear,
  ChevronDown,
  ArrowUp,
  Mic,
  Square,
  ScanLine,
  Sparkles,
  Keyboard,
  X,
  Check,
  ArrowRight,
  Timer,
  Brain,
  MessageCircle,
  Minimize2,
  Trash2,
  Play,
  Search,
  ScanEye,
  Volume2,
  VolumeX,
  MousePointerClick,
} from 'lucide-react'
import '@fontsource-variable/manrope/index.css'
import './style.css'
import { Orb } from './Orb'
import orb from './orb.webp'
import { bridge, call, native } from './bridge'
import { record } from './Voice'
import {
  speak as ttsSpeak,
  stopSpeaking,
  isSpeaking,
  acknowledge,
  smallTalkResponse,
  getVoices,
  setVoice,
  setRate,
  isSupported as ttsSupported,
} from './Speak'
import { Settings } from './Settings'
import { Point } from './Point'
import { Apps, Activity, CopyButton, CalculatorPanel, TimerPanel, clock, icons } from './Tools'
const tabs = [
  ['Companion', AudioLines],
  ['Activity', History],
  ['Apps & sites', LayoutGrid],
]
const modes = [
  ['Auto', Sparkles, 'Local tools, then Google Decision'],
  ['Ask', MessageCircle, 'Direct, read-only answers'],
  ['Deep', Brain, 'Longer answers, more reasoning on Groq'],
  ['Show', ScanEye, 'Explain what is on screen, never act'],
  ['Hands', MousePointerClick, 'Act on screen: click, type, scroll'],
]
function Dialog({ title, close, children }) {
  const ref = useRef()
  useEffect(() => {
    ref.current.showModal()
    return () => ref.current?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
      aria-label={title}
    >
      <article>
        <div className="spread">
          <h2>{title}</h2>
          <button aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </article>
    </dialog>
  )
}
// Drawing overlay: transparent, click-through window that renders
// AI-driven annotations over other windows. Like NUS "The Knot draws
// on your screen" — rings, underlines, rects, arrows with labels.
// Loaded in a separate BrowserWindow with hash '#overlay'.
function Overlay() {
  const [shapes, setShapes] = useState([])
  useEffect(() => {
    const unsub = bridge.subscribe((v) => {
      if (v.shapes !== undefined) setShapes(v.shapes)
    })
    return unsub
  }, [])
  if (!shapes.length) return null
  return (
    <svg
      style={{ position: 'fixed', inset: 0, width: '100vw', height: '100vh', pointerEvents: 'none' }}
      className="draw-overlay"
    >
      {shapes.map((s, i) => {
        const label = s.label
        const color = s.confidence >= 0.8 ? '#658efd' : s.confidence >= 0.5 ? '#b59afc' : '#f59e0b'
        // Place the label above the annotation.
        const labelY =
          s.type === 'ring'
            ? s.y - (s.radius || 30) - 8
            : s.type === 'rect'
              ? s.y - 8
              : s.type === 'underline' || s.type === 'arrow'
                ? Math.min(s.y1, s.y2) - 8
                : 0
        const labelX =
          s.type === 'ring'
            ? s.x
            : s.type === 'rect'
              ? s.x + s.width / 2
              : s.type === 'underline' || s.type === 'arrow'
                ? (s.x1 + s.x2) / 2
                : 0
        return (
          <g key={i} className="draw-annotation" style={{ animationDelay: `${i * 150}ms` }}>
            {s.type === 'ring' && (
              <>
                <circle
                  cx={s.x}
                  cy={s.y}
                  r={(s.radius || 30) + 6}
                  fill="none"
                  stroke={color}
                  strokeWidth="2"
                  opacity="0.3"
                  className="draw-ring-outer"
                />
                <circle
                  cx={s.x}
                  cy={s.y}
                  r={s.radius || 30}
                  fill="none"
                  stroke={color}
                  strokeWidth="3"
                  className="draw-ring"
                />
                <circle cx={s.x} cy={s.y} r="3" fill={color} className="draw-dot" />
              </>
            )}
            {s.type === 'underline' && (
              <line
                x1={s.x1}
                y1={s.y1 + 4}
                x2={s.x2}
                y2={s.y2 + 4}
                stroke={color}
                strokeWidth="3"
                strokeLinecap="round"
                className="draw-line"
              />
            )}
            {s.type === 'rect' && (
              <>
                <rect
                  x={s.x}
                  y={s.y}
                  width={s.width}
                  height={s.height}
                  fill={color}
                  fillOpacity="0.08"
                  stroke={color}
                  strokeWidth="2"
                  rx="6"
                  className="draw-rect"
                />
                {/* Corner markers for precision */}
                {[
                  [s.x, s.y],
                  [s.x + s.width, s.y],
                  [s.x, s.y + s.height],
                  [s.x + s.width, s.y + s.height],
                ].map(([cx, cy], j) => (
                  <circle key={j} cx={cx} cy={cy} r="3" fill={color} />
                ))}
              </>
            )}
            {s.type === 'arrow' && (
              <>
                <defs>
                  <marker
                    id={`arrow-${i}`}
                    markerWidth="10"
                    markerHeight="10"
                    refX="8"
                    refY="5"
                    orient="auto"
                  >
                    <path d="M0,0 L10,5 L0,10 Z" fill={color} />
                  </marker>
                </defs>
                <line
                  x1={s.x1}
                  y1={s.y1}
                  x2={s.x2}
                  y2={s.y2}
                  stroke={color}
                  strokeWidth="3"
                  strokeLinecap="round"
                  markerEnd={`url(#arrow-${i})`}
                  className="draw-line"
                />
                <circle cx={s.x1} cy={s.y1} r="4" fill={color} className="draw-dot" />
              </>
            )}
            {label && (
              <g className="draw-label-group">
                <rect
                  x={labelX - (label.length * 3.5 + 6)}
                  y={labelY - 16}
                  width={label.length * 7 + 12}
                  height="22"
                  fill="rgba(10,10,10,0.92)"
                  stroke={color}
                  strokeWidth="1"
                  rx="4"
                />
                <text
                  x={labelX}
                  y={labelY - 1}
                  fill={color}
                  fontSize="13"
                  fontFamily="system-ui, sans-serif"
                  fontWeight="600"
                  textAnchor="middle"
                  className="draw-label"
                >
                  {label}
                </text>
              </g>
            )}
          </g>
        )
      })}
    </svg>
  )
}
function App() {
  const [p, update] = useState(),
    [tab, page] = useState('Companion'),
    [dialog, open] = useState(''),
    [setting, section] = useState('Providers'),
    [mode, choose] = useState('Auto'),
    [menu, toggle] = useState(false)
  const [text, set] = useState(''),
    [image, attach] = useState(''),
    [reply, answer] = useState(null),
    [busy, wait] = useState(false),
    [voice, speak] = useState(''),
    [speaking, setSpeaking] = useState(false),
    [dictating, setDictating] = useState(false),
    [note, write] = useState(''),
    [timer, setTimer] = useState({ left: 300 }),
    [follow, link] = useState(false)
  const input = useRef(),
    session = useRef(0),
    mic = useRef(),
    dictMic = useRef(),
    held = useRef(false),
    voiceId = useRef(0),
    last = useRef(Date.now()),
    out = useRef()
  const refresh = () => call('status').then((s) => { update(s); return s })
  // Apply voice settings from prefs whenever they change.
  useEffect(() => {
    if (!p) return
    if (p.voiceName) setVoice(p.voiceName)
    if (p.voiceRate) setRate(p.voiceRate)
  }, [p?.voiceName, p?.voiceRate])
  // Speak text aloud if voice output is enabled. Mirrors NUS Companion:
  // the app says its answers back.
  function say(text, opts = {}) {
    if (!p?.voiceOutput || !text || !ttsSupported()) return
    setSpeaking(true)
    ttsSpeak(text, {
      ...opts,
      onEnd: () => setSpeaking(false),
    })
  }
  const focus = () => requestAnimationFrame(() => input.current?.focus())
  function settings(t) {
    if (busy || voice || reply?.id) stop()
    section(t)
    open('Settings')
  }
  function stopVoice() {
    voiceId.current++
    if (mic.current) set('')
    mic.current?.(true)
    mic.current = null
    held.current = false
    speak('')
  }
  function stopSpeakingAll() {
    stopSpeaking()
    setSpeaking(false)
  }
  function stop() {
    session.current++
    stopVoice()
    stopSpeakingAll()
    if (dictating) {
      dictMic.current?.(true)
      setDictating(false)
      dictMic.current = null
    }
    wait(false)
    call('cancel')
    answer((r) => (r?.partial ? { text: r.partial + '\n\nStopped.', provider: r.provider } : null))
  }
  function dismiss() {
    stop()
    attach('')
    if (native) call('clearDraw')
  }
  function clear() {
    stop()
    if (native) call('clearDraw')
    link(false)
    answer(null)
    set('')
    attach('')
    write('')
    open('')
    call('clear').then(update)
  }
  function nav(t) {
    if (t !== tab) {
      stop()
      attach('')
      link(false)
      page(t)
      toggle(false)
      refresh()
    }
  }
  function launch(id, seconds) {
    if (seconds) setTimer({ left: seconds, end: Date.now() + seconds * 1000 })
    open({ note: 'Quick note', calculator: 'Calculator', timer: 'Timer' }[id])
  }
  function point() {
    if (p.paused || busy || voice) return
    stop()
    link(false)
    page('Companion')
    open('Point & ask')
  }
  function listen() {
    if (!p.model) {
      settings('Voice')
      return
    }
    if (mic.current) {
      mic.current()
      return
    }
    // Interrupt any spoken response — like NUS "Cut it off."
    if (speaking) {
      stopSpeakingAll()
      return
    }
    if (busy || p.paused || voice) return
    const id = ++voiceId.current
    const previous = text
    answer(null)
    page('Companion')
    mic.current = record(
      (state) => {
        if (id !== voiceId.current) return
        speak(state)
        if (!state) mic.current = null
      },
      (t, final) => {
        if (id === voiceId.current) {
          set((previous + ' ' + t).trim())
          if (final) {
            // Auto-submit after voice — NUS fires while you're still talking.
            const query = (previous + ' ' + t).trim()
            if (query) submit(query, mode)
          }
        }
      },
      (message) => {
        if (id === voiceId.current) {
          speak('')
          mic.current = null
          answer({ error: message })
        }
      },
    )
  }
  // Dictation: like NUS Ctrl+Win. Record, transcribe, type into any app.
  // The GalileoX window stays in the background so the focused app
  // receives the typed text.
  function dictation() {
    if (!p.model) return // No model — can't transcribe
    if (dictating) {
      // Stop: finalize recording, transcribe, type into focused window.
      dictMic.current?.()
      return
    }
    if (busy || voice) return
    const id = ++voiceId.current
    setDictating(true)
    stopSpeakingAll()
    dictMic.current = record(
      (state) => {
        if (id !== voiceId.current) return
        if (!state) {
          setDictating(false)
          dictMic.current = null
        }
      },
      async (t, final) => {
        if (id !== voiceId.current || !final) return
        // Type the transcribed text into whatever window has focus.
        try {
          await call('dictateType', { text: t })
        } catch (e) {
          answer({ error: 'Dictation failed: ' + e.message })
        }
        setDictating(false)
        dictMic.current = null
      },
      (message) => {
        if (id !== voiceId.current) return
        setDictating(false)
        dictMic.current = null
        answer({ error: 'Dictation: ' + message })
      },
    )
  }
  async function submit(value = text, selected = mode) {
    if (busy || voice || p.paused) return
    const query = value.trim() || (image ? 'Explain this screen and suggest one next step.' : '')
    if (!query) {
      focus()
      return
    }
    const id = ++session.current
    page('Companion')
    toggle(false)
    wait(true)
    answer({ stage: 'Working', query })
    set('')
    // Spoken acknowledgment before processing — like NUS "On it.", "Looking."
    if (p.voiceOutput && ttsSupported()) {
      const small = smallTalkResponse(query)
      if (small) {
        say(small)
      } else if (selected === 'Show') {
        acknowledge('show')
      } else if (/^(open|launch|start|bring up)/i.test(query)) {
        acknowledge('launch')
      } else {
        acknowledge('answer')
      }
    }
    try {
      const result = await call('submit', { text: query, mode: selected, image, follow })
      if (id !== session.current || result.cancelled) return
      attach('')
      link(false)
      if (result.tool) {
        answer(null)
        launch(result.tool, result.seconds)
      } else answer({ ...result, query })
      // Speak the answer — the core NUS feature: it talks back.
      if (result.text && !result.suggest) {
        say(result.text)
      }
    } catch (e) {
      if (id === session.current) {
        set((current) => current || value)
        answer((old) => ({
          error: old?.partial ? `${old.partial}\n\nIncomplete: ${e.message}` : e.message,
        }))
      }
    } finally {
      if (id === session.current) {
        wait(false)
        refresh()
      }
    }
  }
  async function approve() {
    const id = session.current
    wait(true)
    try {
      const result = await call('approve', { id: reply.id })
      if (id !== session.current) return
      answer({ ...reply, approved: true, id: null, text: result.text })
      if (result.tool) launch(result.tool)
    } catch (e) {
      if (id === session.current) answer({ error: e.message })
    } finally {
      if (id === session.current) {
        wait(false)
        refresh()
      }
    }
  }
  useEffect(() => {
    refresh().then((s) => {
      if (s && !s.onboarded) open('Welcome')
    })
    const ping = () => (last.current = Date.now())
    const timeout = setInterval(() => {
      if (Date.now() - last.current > 600000) {
        clear()
        ping()
      }
    }, 10000)
    window.addEventListener('pointerdown', ping)
    window.addEventListener('keydown', ping)
    return () => {
      clearInterval(timeout)
      window.removeEventListener('pointerdown', ping)
      window.removeEventListener('keydown', ping)
    }
  }, [])
  useEffect(() => {
    if (!timer.end) return
    const tick = setInterval(() => {
      const left = Math.max(0, Math.ceil((timer.end - Date.now()) / 1000))
      setTimer({ left, end: left ? timer.end : null })
      if (!left) {
        clearInterval(tick)
        open('Timer finished')
      }
    }, 250)
    return () => clearInterval(tick)
  }, [timer.end])
  useEffect(() => {
    if (out.current) out.current.scrollTop = out.current.scrollHeight
  }, [reply?.partial])
  useEffect(() => {
    if (!p) return
    const unsub = bridge.subscribe((v) => {
      switch (v.action) {
        case 'clear':
          clear()
          break
        case 'stop':
          stop()
          break
        case 'refresh':
          stop()
          open('')
          refresh()
          break
        case 'focus':
          nav('Companion')
          open('')
          focus()
          break
        case 'point':
          point()
          break
        case 'talk':
          if (!dialog) listen()
          break
        case 'dictate':
          dictation()
          break
        case 'draw':
          if (v.shapes) setShapes(v.shapes)
          break
        default:
          if (busy) answer((old) => ({ ...old, ...v }))
      }
    })
    function key(e) {
      if (dialog) return
      if (e.key === 'Escape') {
        if (menu) toggle(false)
        else if (speaking) stopSpeakingAll()
        else if (voice || reply || busy) stop()
        else if (image) attach('')
        else if (tab !== 'Companion') nav('Companion')
        else input.current?.blur()
        return
      }
      if (e.repeat || p.paused) return
      const combo = [
        e.ctrlKey ? 'Control' : '',
        e.altKey ? 'Alt' : e.shiftKey ? 'Shift' : '',
        e.code === 'Space' ? 'Space' : e.key.toUpperCase(),
      ].join('+')
      if (combo === p.shortcut) {
        e.preventDefault()
        nav('Companion')
        focus()
        return
      }
      if (combo === p.talk) {
        e.preventDefault()
        listen()
        return
      }
      if (combo === p.point) {
        e.preventDefault()
        point()
        return
      }
      if (e.target.closest('input,textarea,select,button') || tab !== 'Companion' || p.paused) return
      if (e.code === 'Space' && !busy && !voice) {
        e.preventDefault()
        held.current = true
        listen()
      } else if (e.key === '/' && !e.ctrlKey) {
        e.preventDefault()
        focus()
      }
    }
    function up(e) {
      if (e.code === 'Space' && held.current) {
        held.current = false
        mic.current?.()
      }
    }
    function blur() {
      if (held.current) stopVoice()
      if (reply?.id && !busy) stop()
    }
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      unsub()
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
    }
  })
  if (!p) return null
  const ModeIcon = modes.find(([m]) => m === mode)[1]
  const close = () => open('')
  const paused = p.paused
  return (
    <div
      className={
        'shell' +
        (p.contrast ? ' contrast' : '') +
        (p.textSize !== 'normal' ? ' text-' + p.textSize : '')
      }
      onPointerDown={(e) => {
        if (!e.target.closest('.mode-pill, .popup')) toggle(false)
      }}
    >
      <header className="overlay-bar">
        <button className="brand" onClick={() => nav('Companion')}>
          <img src="./mark.svg" alt="" />
          Galileo<span>X</span>
        </button>
        <div className="grow" />
        <button
          className="status"
          aria-label={paused ? 'Paused' : p.cloud ? 'Cloud enabled' : 'Local mode'}
          onClick={() => settings(paused ? 'Privacy' : 'Providers')}
        >
          <i className={paused ? 'paused' : ''} />
          <small>{paused ? 'Paused' : p.cloud ? 'Cloud' : 'Local'}</small>
        </button>
        <button
          aria-label="Apps and sites"
          aria-pressed={tab === 'Apps & sites'}
          onClick={() => nav('Apps & sites')}
        >
          <LayoutGrid />
        </button>
        <button
          aria-label="Activity"
          aria-pressed={tab === 'Activity'}
          onClick={() => nav('Activity')}
        >
          <History />
        </button>
        {native && (
          <button aria-label="Collapse to orb" onClick={() => call('collapse')}>
            <Minimize2 />
          </button>
        )}
        <button onClick={() => settings('Providers')} aria-label="Settings">
          <Gear />
        </button>
      </header>
      {tab === 'Apps & sites' ? (
        <Apps p={p} update={update} submit={submit} />
      ) : tab === 'Activity' ? (
        <Activity p={p} clear={clear} />
      ) : (
        <main className="overlay">
          <div className="palette">
            {dictating && (
              <div className="dictation-banner">
                <Volume2 size={16} />
                Dictating — speak, then press the shortcut again to type into your app
              </div>
            )}
            {!reply && (
              <div className="orb-row">
                <Orb active={!!voice || speaking} speaking={speaking} />
              </div>
            )}
            {reply && (
              <section className="result card" aria-live="polite">
                <div className="row">
                  <img width="22" src={orb} alt="" />
                  <strong>{reply.provider || 'GalileoX'}</strong>
                  <span className="grow truncate">{reply.query}</span>
                  <button aria-label="Dismiss result" onClick={dismiss}>
                    <X />
                  </button>
                </div>
                <div className="output" ref={out}>
                  {reply.suggest
                    ? `“${reply.suggest.found}” is installed but not approved yet. Approve it to launch with “Open ${reply.suggest.name}” from now on.`
                    : reply.error ||
                      reply.text ||
                      reply.partial ||
                      (busy
                        ? (reply.stage || 'Working') + '…'
                        : 'Review before continuing · expires in 30 seconds')}
                  {reply.show && reply.summary && (
                    <div className="show-summary">{reply.summary}</div>
                  )}
                  {reply.steps?.map((s, i) => (
                    <div key={i} className="step">
                      {s.kind === 'action' ? (
                        <span className="hands-step">
                          <MousePointerClick size={14} />
                          {s.type === 'click'
                            ? `Click at (${s.x}, ${s.y})`
                            : s.type === 'type'
                              ? `Type: "${s.text}"`
                              : s.type === 'key'
                                ? `Press: ${s.combo}`
                                : s.type === 'scroll'
                                  ? `Scroll ${s.amount > 0 ? 'down' : 'up'} ${Math.abs(s.amount)}`
                                  : s.type === 'wait'
                                    ? `Wait ${s.ms}ms`
                                    : s.type}
                        </span>
                      ) : s.kind === 'launch' ? (
                        `Launch ${s.target.name} · ${s.target.url || s.target.path || 'Built-in tool'}`
                      ) : s.kind === 'manual' ? (
                        'Manual: ' + s.instruction
                      ) : (
                        <>
                          <strong>
                            {s.kind === 'copy'
                              ? 'Manual insert · Copy or append to Quick note'
                              : 'Draft'}
                          </strong>
                          <div>{s.text}</div>
                          {!reply.id && (
                            <>
                              <CopyButton text={s.text} />
                              <button
                                className="sub"
                                onClick={() => {
                                  write((n) => n + (n ? '\n' : '') + s.text)
                                  open('Quick note')
                                }}
                              >
                                Append to Quick note
                              </button>
                            </>
                          )}
                        </>
                      )}
                    </div>
                  ))}
                </div>
                <div className="row">
                  {!busy && reply.text && <CopyButton text={reply.text} />}
                  {reply.show && reply.shapes?.length > 0 && (
                    <button
                      className="sub"
                      onClick={() => call('clearDraw').then(() =>
                        answer((r) => ({ ...r, shapes: [] })),
                      )}
                    >
                      <X size={14} />
                      Clear annotations
                    </button>
                  )}
                  {reply.suggest && (
                    <button
                      className="primary"
                      onClick={async () => {
                        try {
                          await call('quickApprove', {
                            name: reply.suggest.name,
                            path: reply.suggest.path,
                          })
                          answer(null)
                          refresh()
                        } catch (e) {
                          answer({ error: e.message, query: reply.query })
                        }
                      }}
                    >
                      <Check />
                      Approve & launch {reply.suggest.name}
                    </button>
                  )}
                  {reply.error && mode === 'Auto' && /^open /i.test(text) && (
                    <button className="sub" onClick={() => nav('Apps & sites')}>
                      Apps & sites
                    </button>
                  )}
                  {reply.error && (
                    <button className="sub" onClick={() => settings('Providers')}>
                      <Gear />
                      Settings
                    </button>
                  )}
                  {reply.follow && (
                    <button
                      className="sub"
                      onClick={() => {
                        choose('Ask')
                        link(true)
                        focus()
                      }}
                    >
                      Follow up
                      <ArrowRight />
                    </button>
                  )}
                  {reply.id && (
                    <>
                      <button className="primary" disabled={busy} onClick={approve}>
                        Approve plan
                      </button>
                      <button onClick={stop}>Cancel</button>
                    </>
                  )}
                </div>
              </section>
            )}
            {paused ? (
              <button
                className="primary resume"
                onClick={() => call('pause', { value: false }).then(update)}
              >
                <Play />
                Resume
              </button>
            ) : (
              <div className="composer">
                {image && (
                  <div className="attachment">
                    <img src={image} alt="Crop preview" />
                    <button onClick={() => attach('')} aria-label="Remove screenshot">
                      <X />
                    </button>
                  </div>
                )}
                {follow && (
                  <button className="sub chip" onClick={() => link(false)}>
                    Following <X />
                  </button>
                )}
                <div className="input-row">
                  <button
                    className="mode-pill"
                    disabled={!!image}
                    aria-expanded={menu}
                    onClick={() => toggle(!menu)}
                  >
                    <ModeIcon />
                    {image ? 'Ask' : mode}
                    <ChevronDown />
                  </button>
                  <textarea
                    ref={input}
                    rows={1}
                    maxLength={6000}
                    aria-label="Message GalileoX"
                    placeholder={
                      image
                        ? 'Ask about this, or switch to Show me for guidance'
                        : voice
                          ? 'Listening…'
                          : paused
                            ? 'Paused'
                            : 'Open an app, ask, or say what to do…'
                    }
                    value={text}
                    readOnly={!!voice}
                    onChange={(e) => set(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault()
                        if (!image && !e.repeat) submit()
                      }
                    }}
                  />
                  {menu && (
                    <div className="popup">
                      {modes.map(([name, I, sub]) => (
                        <button
                          key={name}
                          onClick={() => {
                            choose(name)
                            toggle(false)
                            link(false)
                            if (name === 'Hands' && !image) point()
                          }}
                        >
                          <I />
                          <div className="grow">
                            {name}
                            <small>{sub}</small>
                          </div>
                          {mode === name && <Check />}
                        </button>
                      ))}
                    </div>
                  )}
                  {!busy && (
                    <button
                      aria-label={
                        voice
                          ? 'Finish recording'
                          : speaking
                            ? 'Stop speaking'
                            : 'Voice input'
                      }
                      className={'mic ' + (voice ? 'live' : speaking ? 'speaking' : '')}
                      onClick={listen}
                    >
                      {voice ? (
                        <Square />
                      ) : speaking ? (
                        <VolumeX />
                      ) : (
                        <Mic />
                      )}
                    </button>
                  )}
                  <button
                    className="point"
                    onClick={point}
                    disabled={busy || !!voice}
                    aria-label="Point and ask"
                  >
                    <ScanLine />
                  </button>
                  <button
                    className="send"
                    disabled={!!voice}
                    aria-label={busy ? 'Stop' : image ? 'Send to Google' : 'Send'}
                    onClick={() => (busy ? stop() : submit())}
                  >
                    {busy ? <Square /> : <ArrowUp />}
                  </button>
                </div>
              </div>
            )}
            {!reply && !image && !paused && (
              <div className="chips">
                {[
                  ['calculator', 'Calculator'],
                  ['timer', 'Timer'],
                  ['note', 'Note'],
                ].map(([id, label]) => {
                  const I = icons[id]
                  return (
                    <button
                      key={id}
                      disabled={!!voice}
                      className="chip"
                      onClick={() =>
                        submit('Open ' + p.targets.find((t) => t.id === id).name, 'Auto')
                      }
                    >
                      <I />
                      {label}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </main>
      )}
      <footer className="overlay-foot">
        <button onClick={() => settings('Shortcuts')} aria-label="Shortcuts">
          <Keyboard />
        </button>
        {timer.end && (
          <button className="sub" onClick={() => open('Timer')}>
            <Timer />
            {clock(timer.left)}
          </button>
        )}
        <span className="grow" />
        <div className="hints">
          <kbd>Space</kbd> talk
          <kbd>/</kbd> focus
          <kbd>Esc</kbd> stop
        </div>
      </footer>
      {dialog && (
        <Dialog key={dialog} title={dialog} close={close}>
          {dialog === 'Settings' && (
            <Settings p={p} update={update} initial={setting} close={close} clear={clear} />
          )}
          {dialog === 'Welcome' && (
            <div className="onboard">
              <Orb active={false} />
              <h2>Welcome to GalileoX</h2>
              <p>A local-first desktop companion. Try commands right away — no setup needed.</p>
              <div className="features">
                <div>
                  <strong>Open apps</strong>
                  Type “Open calculator” or discover installed apps in Apps &amp; sites.
                </div>
                <div>
                  <strong>Voice</strong>
                  Hold Space to talk. Transcribed locally with Whisper.
                </div>
                <div>
                  <strong>Shortcuts</strong>
                  Say “When I say music, open Spotify” to create aliases.
                </div>
                <div>
                  <strong>Routines</strong>
                  Launch multiple apps: “When I say coding, open Docs and Calculator”.
                </div>
              </div>
              <button
                className="primary"
                onClick={async () => {
                  await call('onboard')
                  update(await call('status'))
                  close()
                }}
              >
                <Sparkles />
                Get started
              </button>
            </div>
          )}
          {dialog === 'Calculator' && <CalculatorPanel />}
          {dialog === 'Timer' && <TimerPanel timer={timer} setTimer={setTimer} />}
          {dialog === 'Timer finished' && (
            <button className="primary" onClick={close}>
              Done
            </button>
          )}
          {dialog === 'Quick note' && (
            <>
              <textarea
                autoFocus
                rows={8}
                className="notearea"
                placeholder="Write a quick note…"
                value={note}
                onChange={(e) => write(e.target.value)}
              />
              <small>Session only · Copy before clearing or leaving.</small>
              <div className="spread">
                <CopyButton text={note} />
                <button className="sub" onClick={() => write('')}>
                  <Trash2 />
                  Clear
                </button>
              </div>
            </>
          )}
          {dialog === 'Point & ask' && (
            <Point
              attach={(img) => {
                attach(img)
                close()
                focus()
              }}
              setText={(t) => {
                set(t)
                close()
                focus()
              }}
            />
          )}
        </Dialog>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')).render(
  location.hash === '#widget' && native ? (
    <button className="widget" onClick={() => call('show')} aria-label="Open GalileoX">
      <img src={orb} alt="" />
    </button>
  ) : location.hash === '#overlay' && native ? (
    <Overlay />
  ) : (
    <App />
  ),
)
