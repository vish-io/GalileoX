import React, { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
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
  ScanEye,
  MousePointerClick,
  Volume2,
  VolumeX,
  Copy,
  Settings as Gear,
  ChevronDown,
  Play,
} from 'lucide-react'
import '@fontsource-variable/manrope/index.css'
import './style.css'
import { Orb } from './Orb'
import { Knot, KNOT_STATES } from './Knot'
import { playCue, setSoundEnabled } from './sound'
import orb from './orb.webp'
import { bridge, call, native } from './bridge'
import { record } from './Voice'
import {
  speak as ttsSpeak,
  stopSpeaking,
  acknowledge,
  smallTalkResponse,
  setVoice,
  setRate,
  setFableMode,
  isSupported as ttsSupported,
} from './Speak'
import { Settings } from './Settings'
import { Point } from './Point'
import { Apps, Activity, CopyButton, CalculatorPanel, TimerPanel, clock, icons } from './Tools'

const modes = [
  ['Auto', Sparkles, 'Local + Decision'],
  ['Ask', MessageCircle, 'Direct answer'],
  ['Deep', Brain, 'More reasoning'],
  ['Show', ScanEye, 'Annotate screen'],
  ['Hands', MousePointerClick, 'Act on screen'],
]

// ── FLOATING OVERLAY ─────────────────────────────────────────────
// This IS the app. Always visible, always on top. Compact.
// Only the orb is draggable (-webkit-app-region: drag).
// All buttons/input are explicitly no-drag.
function Overlay() {
  const [p, update] = useState(),
    [mode, choose] = useState('Auto'),
    [menu, toggle] = useState(false),
    [text, set] = useState(''),
    [image, attach] = useState(''),
    [reply, answer] = useState(null),
    [busy, wait] = useState(false),
    [voice, speak] = useState(''),
    [speaking, setSpeaking] = useState(false),
    [dictating, setDictating] = useState(false),
    [note, write] = useState(''),
    [timer, setTimer] = useState({ left: 300 }),
    [follow, link] = useState(false),
    [panel, setPanel] = useState(''),
    [setting, section] = useState('Providers')
  const input = useRef(),
    session = useRef(0),
    mic = useRef(),
    dictMic = useRef(),
    held = useRef(false),
    voiceId = useRef(0),
    out = useRef()
  const refresh = () => call('status').then((s) => { update(s); return s })
  const focus = () => requestAnimationFrame(() => input.current?.focus())
  useEffect(() => {
    if (!p) return
    if (p.voiceName) setVoice(p.voiceName)
    if (p.voiceRate) setRate(p.voiceRate)
    setSoundEnabled(p.soundCues !== false)
    setFableMode(p.fableVoice === true)
  }, [p?.voiceName, p?.voiceRate, p?.soundCues, p?.fableVoice])
  function say(t, o = {}) {
    if (!p?.voiceOutput || !t || !ttsSupported()) return
    setSpeaking(true)
    ttsSpeak(t, { ...o, onEnd: () => setSpeaking(false) })
  }
  // Map app state to Knot visual state
  function knotState() {
    if (p?.paused) return 'sleeping'
    if (voice) return 'listening'
    if (speaking) return 'speaking'
    if (busy) {
      const stage = reply?.stage || ''
      if (stage.includes('Classif')) return 'thinking'
      if (stage.includes('Plann')) return 'thinking'
      return 'working'
    }
    if (reply?.error) return 'error'
    if (reply?.text && !busy) return 'done'
    return 'idle'
  }
  function stopSpeakingAll() { stopSpeaking(); setSpeaking(false) }
  function stopVoice() {
    voiceId.current++
    if (mic.current) set('')
    mic.current?.(true)
    mic.current = null
    held.current = false
    speak('')
  }
  function stop() {
    session.current++
    stopVoice()
    stopSpeakingAll()
    wait(false)
    call('cancel')
    answer(null)
  }
  function dismiss() {
    stop()
    attach('')
    if (native) call('clearDraw')
  }
  function listen() {
    if (!p.model) { openPanel('settings', 'Voice'); return }
    if (mic.current) { mic.current(); return }
    if (speaking) { stopSpeakingAll(); return }
    if (busy || p.paused || voice) return
    const id = ++voiceId.current
    const prev = text
    answer(null)
    playCue('listenStart')
    mic.current = record(
      (s) => { if (id === voiceId.current) { speak(s); if (!s) mic.current = null } },
      (t, final) => {
        if (id !== voiceId.current) return
        set((prev + ' ' + t).trim())
        if (final) { const q = (prev + ' ' + t).trim(); if (q) submit(q, mode) }
      },
      (msg) => { if (id === voiceId.current) { speak(''); mic.current = null; answer({ error: msg }) } },
    )
  }
  function dictation() {
    if (!p.model) return
    if (dictating) { dictMic.current?.(); return }
    if (busy || voice) return
    const id = ++voiceId.current
    setDictating(true)
    stopSpeakingAll()
    dictMic.current = record(
      (s) => { if (id !== voiceId.current) return; if (!s) { setDictating(false); dictMic.current = null } },
      async (t, final) => {
        if (id !== voiceId.current || !final) return
        try { await call('dictateType', { text: t }) } catch (e) { answer({ error: 'Dictation: ' + e.message }) }
        setDictating(false)
        dictMic.current = null
      },
      (msg) => { if (id !== voiceId.current) return; setDictating(false); dictMic.current = null; answer({ error: 'Dictation: ' + msg }) },
    )
  }
  async function submit(value = text, selected = mode) {
    if (busy || voice || p.paused) return
    const query = value.trim() || (image ? 'Explain this screen and suggest one next step.' : '')
    if (!query) { focus(); return }
    const id = ++session.current
    toggle(false)
    wait(true)
    answer({ stage: 'Working', query })
    set('')
    playCue('working')
    if (p.voiceOutput && ttsSupported()) {
      const sm = smallTalkResponse(query)
      if (sm) say(sm)
      else if (selected === 'Show') acknowledge('show')
      else if (/^(open|launch|start|bring up)/i.test(query)) acknowledge('launch')
      else acknowledge('answer')
    }
    try {
      const result = await call('submit', { text: query, mode: selected, image, follow })
      if (id !== session.current || result.cancelled) return
      attach('')
      link(false)
      if (result.tool) { answer(null); openTool(result.tool, result.seconds) }
      else answer({ ...result, query })
      if (result.text && !result.suggest) say(result.text)
      playCue('done')
    } catch (e) {
      if (id === session.current) { set((c) => c || value); answer({ error: e.message }); playCue('error') }
    } finally {
      if (id === session.current) { wait(false); refresh() }
    }
  }
  async function approve() {
    const id = session.current
    wait(true)
    try {
      const result = await call('approve', { id: reply.id })
      if (id !== session.current) return
      answer({ ...reply, approved: true, id: null, text: result.text })
      if (result.tool) openTool(result.tool)
    } catch (e) { if (id === session.current) answer({ error: e.message }) }
    finally { if (id === session.current) { wait(false); refresh() } }
  }
  function openTool(id, seconds) {
    if (seconds) setTimer({ left: seconds, end: Date.now() + seconds * 1000 })
    openPanel({ note: 'note', calculator: 'calc', timer: 'timer' }[id])
  }
  function openPanel(name, settingTab) {
    if (settingTab) section(settingTab)
    setPanel(name)
  }
  function closePanel() { setPanel(''); stop() }
  useEffect(() => {
    refresh().then((s) => { if (s && !s.onboarded && !panel) openPanel('settings', 'Providers') })
  }, [])
  useEffect(() => {
    if (!timer.end) return
    const tick = setInterval(() => {
      const left = Math.max(0, Math.ceil((timer.end - Date.now()) / 1000))
      setTimer({ left, end: left ? timer.end : null })
      if (!left) { clearInterval(tick); openPanel('timer-done') }
    }, 250)
    return () => clearInterval(tick)
  }, [timer.end])
  useEffect(() => { if (out.current) out.current.scrollTop = out.current.scrollHeight }, [reply?.partial])
  useEffect(() => {
    if (!p) return
    const unsub = bridge.subscribe((v) => {
      switch (v.action) {
        case 'clear': dismiss(); break
        case 'stop': stop(); break
        case 'refresh': stop(); refresh(); break
        case 'focus': focus(); break
        case 'point': openPanel('point'); break
        case 'talk': if (!panel) listen(); break
        case 'dictate': dictation(); break
        case 'nav': if (v.tab) { if (native) call('dashboard', { tab: v.tab }); else openPanel(v.tab.toLowerCase()) } break
        default: if (busy) answer((old) => ({ ...old, ...v }))
      }
    })
    function key(e) {
      if (panel) { if (e.key === 'Escape') closePanel(); return }
      if (e.key === 'Escape') {
        if (menu) toggle(false)
        else if (speaking) stopSpeakingAll()
        else if (voice || reply || busy) stop()
        else if (image) attach('')
        else input.current?.blur()
        return
      }
      if (e.repeat || p.paused) return
      const combo = [e.ctrlKey ? 'Control' : '', e.altKey ? 'Alt' : e.shiftKey ? 'Shift' : '', e.code === 'Space' ? 'Space' : e.key.toUpperCase()].join('+')
      if (combo === p.shortcut) { e.preventDefault(); focus(); return }
      if (combo === p.talk) { e.preventDefault(); listen(); return }
      if (combo === p.point) { e.preventDefault(); openPanel('point'); return }
      if (e.target.closest('input,textarea,select,button') || p.paused) return
      if (e.code === 'Space' && !busy && !voice) { e.preventDefault(); held.current = true; listen() }
      else if (e.key === '/' && !e.ctrlKey) { e.preventDefault(); focus() }
    }
    function up(e) { if (e.code === 'Space' && held.current) { held.current = false; mic.current?.() } }
    function blur() { if (held.current) stopVoice() }
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => { unsub(); window.removeEventListener('keydown', key); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur) }
  })
  if (!p) return null
  const ModeIcon = modes.find(([m]) => m === mode)[1]
  const paused = p.paused
  return (
    <div className={'overlay-shell' + (p.contrast ? ' contrast' : '') + (p.textSize !== 'normal' ? ' text-' + p.textSize : '')}
      onPointerDown={(e) => { if (!e.target.closest('.mode-pill-sm, .popup-sm')) toggle(false) }}>
      {/* Orb row — ONLY this is draggable for window movement */}
      <div className="overlay-top">
        <div className="drag-handle"
          onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' }}
          onDrop={async (e) => {
            e.preventDefault()
            const files = Array.from(e.dataTransfer.files || [])
            if (files.length > 0) {
              const file = files[0]
              const path = file.path || file.name
              try {
                const result = await call('fileDrop', { path })
                if (result?.text) { answer({ text: result.text, fileDrop: true, path }); say(result.text) }
              } catch (err) { answer({ error: 'Could not read file: ' + err.message }) }
            }
          }}>
          <Knot state={knotState()} speaking={speaking} onPoint={() => {}} />
        </div>
        <div className="overlay-status">
          <button className="status-pill" aria-label={paused ? 'Paused' : p.cloud ? 'Cloud' : 'Local'}
            onClick={() => openPanel('settings', paused ? 'Privacy' : 'Providers')}>
            <i className={paused ? 'paused' : ''} />
            {paused ? 'Paused' : p.cloud ? 'Cloud' : 'Local'}
          </button>
        </div>
        <button className="icon-btn" aria-label="Settings" onClick={() => openPanel('settings', 'Providers')}>
          <Gear size={16} />
        </button>
      </div>
      {/* Result / answer — inline, expands when there's content */}
      {reply && (
        <section className="overlay-result" aria-live="polite">
          <div className="result-head">
            <img width="16" src={orb} alt="" />
            <strong>{reply.provider || 'GalileoX'}</strong>
            <span className="grow truncate">{reply.query}</span>
            <button className="icon-btn" aria-label="Dismiss" onClick={dismiss}><X size={14} /></button>
          </div>
          <div className="output" ref={out}>
            {reply.suggest
              ? `"${reply.suggest.found}" installed. Approve to launch.`
              : reply.error || reply.text || reply.partial ||
                (busy ? (reply.stage || 'Working') + '…' : 'Review · 30s expiry')}
            {reply.show && reply.summary && <div className="show-summary">{reply.summary}</div>}
            {reply.steps?.map((s, i) => (
              <div key={i} className="step">
                {s.kind === 'action' ? (
                  <span className="hands-step">
                    <MousePointerClick size={12} />
                    {s.type === 'click' ? `Click (${s.x},${s.y})` : s.type === 'type' ? `Type: "${s.text}"` : s.type === 'key' ? `Press ${s.combo}` : s.type === 'scroll' ? `Scroll ${s.amount > 0 ? '↓' : '↑'}` : s.type}
                  </span>
                ) : s.kind === 'launch' ? `Launch ${s.target.name}` : s.kind === 'manual' ? 'Manual: ' + s.instruction : (
                  <>
                    <strong>{s.kind === 'copy' ? 'Copy' : 'Draft'}</strong>
                    <div>{s.text}</div>
                    {!reply.id && <CopyButton text={s.text} />}
                  </>
                )}
              </div>
            ))}
          </div>
          <div className="result-actions">
            {!busy && reply.text && <CopyButton text={reply.text} />}
            {reply.show && reply.shapes?.length > 0 && (
              <button className="sub sm" onClick={() => call('clearDraw').then(() => answer((r) => ({ ...r, shapes: [] })))}>
                <X size={12} /> Clear
              </button>
            )}
            {reply.suggest && (
              <button className="primary sm" onClick={async () => {
                try { await call('quickApprove', { name: reply.suggest.name, path: reply.suggest.path }); answer(null); refresh() }
                catch (e) { answer({ error: e.message }) }
              }}><Check size={14} /> Approve & launch
              </button>
            )}
            {reply.follow && (
              <button className="sub sm" onClick={() => { choose('Ask'); link(true); focus() }}>
                Follow up <ArrowRight size={12} />
              </button>
            )}
            {reply.id && (
              <>
                <button className="primary sm" disabled={busy} onClick={approve}>Approve</button>
                <button className="sm" onClick={dismiss}>Cancel</button>
              </>
            )}
          </div>
        </section>
      )}
      {paused && (
        <button className="primary resume-sm" onClick={() => call('pause', { value: false }).then(update)}>
          <Play size={14} /> Resume
        </button>
      )}
      {dictating && (
        <div className="dictation-banner">
          <Volume2 size={14} /> Dictating — speak, press shortcut again to type
        </div>
      )}
      {/* Composer — always visible */}
      {image && (
        <div className="attachment-sm">
          <img src={image} alt="" />
          <button className="icon-btn" onClick={() => attach('')} aria-label="Remove"><X size={12} /></button>
        </div>
      )}
      {follow && <button className="sub chip sm" onClick={() => link(false)}>Following <X size={10} /></button>}
      <div className="composer-overlay">
        <button className="mode-pill-sm" disabled={!!image} aria-expanded={menu} onClick={() => toggle(!menu)}>
          <ModeIcon size={14} /> {image ? 'Ask' : mode} <ChevronDown size={12} />
        </button>
        {menu && (
          <div className="popup-sm">
            {modes.map(([n, I, sub]) => (
              <button key={n} onClick={() => { choose(n); toggle(false); link(false); if (n === 'Hands' && !image) openPanel('point') }}>
                <I size={14} /> <span className="grow">{n} <small>{sub}</small></span>
                {mode === n && <Check size={12} />}
              </button>
            ))}
          </div>
        )}
        <textarea ref={input} rows={1} maxLength={6000} aria-label="Message GalileoX"
          placeholder={voice ? 'Listening…' : paused ? 'Paused' : 'Ask, open, or say what to do…'}
          value={text} readOnly={!!voice}
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!image && !e.repeat) submit() } }}
        />
        {!busy && (
          <button className={'mic-sm ' + (voice ? 'live' : speaking ? 'speaking' : '')}
            aria-label={voice ? 'Stop' : speaking ? 'Stop speaking' : 'Voice'}
            onClick={listen}>
            {voice ? <Square size={14} /> : speaking ? <VolumeX size={14} /> : <Mic size={14} />}
          </button>
        )}
        <button className="point-sm" onClick={() => openPanel('point')} disabled={busy || !!voice} aria-label="Point and ask">
          <ScanLine size={14} />
        </button>
        <button className="send-sm" disabled={!!voice}
          aria-label={busy ? 'Stop' : image ? 'Send' : 'Send'}
          onClick={() => (busy ? stop() : submit())}>
          {busy ? <Square size={14} /> : <ArrowUp size={14} />}
        </button>
      </div>
      {/* Inline panels — no separate popups, rendered in the overlay */}
      {panel && (
        <div className="panel-overlay">
          <div className="panel-head">
            <strong>{panel === 'settings' ? 'Settings' : panel === 'point' ? 'Point & ask' : panel === 'calc' ? 'Calculator' : panel === 'timer' ? 'Timer' : panel === 'timer-done' ? 'Timer done' : 'Quick note'}</strong>
            <button className="icon-btn" onClick={closePanel} aria-label="Close"><X size={16} /></button>
          </div>
          {panel === 'settings' && <Settings p={p} update={update} initial={setting} close={closePanel} clear={dismiss} />}
          {panel === 'point' && <Point attach={(img) => { attach(img); closePanel(); focus() }} setText={(t) => { set(t); closePanel(); focus() }} />}
          {panel === 'calc' && <CalculatorPanel />}
          {panel === 'timer' && <TimerPanel timer={timer} setTimer={setTimer} />}
          {panel === 'timer-done' && <button className="primary" onClick={closePanel}>Done</button>}
          {panel === 'note' && (
            <>
              <textarea autoFocus rows={6} className="notearea" placeholder="Write a quick note…" value={note} onChange={(e) => write(e.target.value)} />
              <div className="spread"><CopyButton text={note} /><button className="sub" onClick={() => write('')}><X size={14} /> Clear</button></div>
            </>
          )}
        </div>
      )}
      {timer.end && !panel && (
        <button className="sub timer-pill" onClick={() => openPanel('timer')}>
          <Timer size={12} /> {clock(timer.left)}
        </button>
      )}
    </div>
  )
}

// Dashboard renders in a separate window for Settings/Apps/Activity
function Dashboard() {
  const [p, update] = useState(),
    [tab, setTab] = useState('Providers')
  const refresh = () => call('status').then((s) => { update(s); return s })
  useEffect(() => {
    refresh()
    const unsub = bridge.subscribe((v) => { if (v.action === 'nav' && v.tab) setTab(v.tab) })
    return unsub
  }, [])
  if (!p) return null
  return (
    <div className={'shell' + (p.contrast ? ' contrast' : '') + (p.textSize !== 'normal' ? ' text-' + p.textSize : '')}>
      <header className="overlay-bar">
        <button className="brand"><img src="./mark.svg" alt="" />Galileo<span>X</span></button>
        <div className="grow" />
        <button className={tab === 'Providers' ? 'active-tab' : ''} onClick={() => setTab('Providers')}>Providers</button>
        <button className={tab === 'Apps & sites' ? 'active-tab' : ''} onClick={() => setTab('Apps & sites')}>Apps & sites</button>
        <button className={tab === 'Activity' ? 'active-tab' : ''} onClick={() => setTab('Activity')}>Activity</button>
      </header>
      {tab === 'Apps & sites' ? <Apps p={p} update={update} submit={() => {}} /> :
       tab === 'Activity' ? <Activity p={p} clear={() => refresh()} /> :
       <Settings p={p} update={update} initial={tab} close={() => {}} clear={() => refresh()} />}
    </div>
  )
}

createRoot(document.getElementById('root')).render(
  location.hash === '#overlay' && native ? (
    <OverlaySVG />
  ) : location.hash === '#dashboard' && native ? (
    <Dashboard />
  ) : (
    <Overlay />
  ),
)

// Drawing overlay — click-through SVG annotations
function OverlaySVG() {
  const [shapes, setShapes] = useState([])
  useEffect(() => {
    const unsub = bridge.subscribe((v) => { if (v.shapes !== undefined) setShapes(v.shapes) })
    return unsub
  }, [])
  if (!shapes.length) return null
  return (
    <svg style={{ position: 'fixed', inset: 0, width: '100vw', height: '100vh', pointerEvents: 'none' }} className="draw-overlay">
      {shapes.map((s, i) => {
        const color = s.confidence >= 0.8 ? '#658efd' : s.confidence >= 0.5 ? '#b59afc' : '#f59e0b'
        const labelY = s.type === 'ring' ? s.y - (s.radius || 30) - 8 : s.type === 'rect' ? s.y - 8 : (s.y1 || 0) - 8
        const labelX = s.type === 'ring' ? s.x : s.type === 'rect' ? s.x + s.width / 2 : ((s.x1 || 0) + (s.x2 || 0)) / 2
        return (
          <g key={i} className="draw-annotation" style={{ animationDelay: `${i * 150}ms` }}>
            {s.type === 'ring' && (
              <>
                <circle cx={s.x} cy={s.y} r={(s.radius || 30) + 6} fill="none" stroke={color} strokeWidth="2" opacity="0.3" className="draw-ring-outer" />
                <circle cx={s.x} cy={s.y} r={s.radius || 30} fill="none" stroke={color} strokeWidth="3" className="draw-ring" />
                <circle cx={s.x} cy={s.y} r="3" fill={color} className="draw-dot" />
              </>
            )}
            {s.type === 'underline' && <line x1={s.x1} y1={(s.y1 || 0) + 4} x2={s.x2} y2={(s.y2 || 0) + 4} stroke={color} strokeWidth="3" strokeLinecap="round" className="draw-line" />}
            {s.type === 'rect' && (
              <>
                <rect x={s.x} y={s.y} width={s.width} height={s.height} fill={color} fillOpacity="0.08" stroke={color} strokeWidth="2" rx="6" className="draw-rect" />
                {[[s.x, s.y], [s.x + s.width, s.y], [s.x, s.y + s.height], [s.x + s.width, s.y + s.height]].map(([cx, cy], j) => <circle key={j} cx={cx} cy={cy} r="3" fill={color} />)}
              </>
            )}
            {s.type === 'arrow' && (
              <>
                <defs><marker id={`a-${i}`} markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto"><path d="M0,0 L10,5 L0,10 Z" fill={color} /></marker></defs>
                <line x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke={color} strokeWidth="3" strokeLinecap="round" markerEnd={`url(#a-${i})`} className="draw-line" />
                <circle cx={s.x1} cy={s.y1} r="4" fill={color} className="draw-dot" />
              </>
            )}
            {s.label && (
              <g className="draw-label-group">
                <rect x={labelX - (s.label.length * 3.5 + 6)} y={labelY - 16} width={s.label.length * 7 + 12} height="22" fill="rgba(10,10,10,0.92)" stroke={color} strokeWidth="1" rx="4" />
                <text x={labelX} y={labelY - 1} fill={color} fontSize="13" fontFamily="system-ui" fontWeight="600" textAnchor="middle" className="draw-label">{s.label}</text>
              </g>
            )}
          </g>
        )
      })}
    </svg>
  )
}
