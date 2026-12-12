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
} from 'lucide-react'
import '@fontsource-variable/manrope/index.css'
import './style.css'
import { Orb } from './Orb'
import orb from './orb.webp'
import { bridge, call, native } from './bridge'
import { record } from './Voice'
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
    [note, write] = useState(''),
    [timer, setTimer] = useState({ left: 300 }),
    [follow, link] = useState(false)
  const input = useRef(),
    session = useRef(0),
    mic = useRef(),
    held = useRef(false),
    voiceId = useRef(0),
    last = useRef(Date.now()),
    out = useRef()
  const refresh = () => call('status').then((s) => { update(s); return s })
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
  function stop() {
    session.current++
    stopVoice()
    wait(false)
    call('cancel')
    answer((r) => (r?.partial ? { text: r.partial + '\n\nStopped.', provider: r.provider } : null))
  }
  function clear() {
    stop()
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
          if (final) focus()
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
    try {
      const result = await call('submit', { text: query, mode: selected, image, follow })
      if (id !== session.current || result.cancelled) return
      attach('')
      link(false)
      if (result.tool) {
        answer(null)
        launch(result.tool, result.seconds)
      } else answer({ ...result, query })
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
        default:
          if (busy) answer((old) => ({ ...old, ...v }))
      }
    })
    function key(e) {
      if (dialog) return
      if (e.key === 'Escape') {
        if (menu) toggle(false)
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
      className="shell"
      onPointerDown={(e) => {
        if (!e.target.closest('.mode')) toggle(false)
      }}
    >
      <header>
        <button className="brand" onClick={() => nav('Companion')}>
          <img src="./mark.svg" alt="" />
          Galileo<span>X</span>
        </button>
        <nav>
          {tabs.map(([label, I]) => (
            <button key={label} aria-pressed={label === tab} onClick={() => nav(label)}>
              <I />
              {label}
            </button>
          ))}
        </nav>
        <div className="controls">
          <button className="status" onClick={() => settings(paused ? 'Privacy' : 'Providers')}>
            <i className={paused ? 'paused' : ''} />
            {paused ? 'Paused' : p.cloud ? 'Cloud enabled' : 'Local mode'}
          </button>
          <em />
          {native && (
            <button aria-label="Floating orb" onClick={() => call('collapse')}>
              <Minimize2 />
            </button>
          )}
          <button onClick={() => settings('Providers')} aria-label="Settings">
            <Gear />
          </button>
        </div>
      </header>
      {tab === 'Apps & sites' ? (
        <Apps p={p} update={update} submit={submit} />
      ) : tab === 'Activity' ? (
        <Activity p={p} clear={clear} />
      ) : (
        <main className={reply ? 'chat' : ''}>
          <div className="workspace">
            {!reply ? (
              <>
                <Orb active={!!voice} />
                <h1>{paused ? 'Companion paused' : voice || 'How can I help?'}</h1>
                <p className="intro">
                  {paused
                    ? 'Resume to use shortcuts, voice and commands.'
                    : voice
                      ? 'Review your transcript before sending.'
                      : 'Ask a question, open an app, or tell me what to do.'}
                </p>
              </>
            ) : (
              <section className="result panel" aria-live="polite">
                <div className="row">
                  <img width="32" src={orb} alt="" />
                  <strong>{reply.provider || 'GalileoX'}</strong>
                  <span className="grow truncate">{reply.query}</span>
                  <button aria-label="Dismiss result" onClick={stop}>
                    <X />
                  </button>
                </div>
                <div className="output" ref={out}>
                  {reply.error ||
                    reply.text ||
                    reply.partial ||
                    (busy
                      ? (reply.stage || 'Working') + '…'
                      : 'Review before continuing · expires in 30 seconds')}
                  {reply.steps?.map((s, i) => (
                    <div key={i} className="step">
                      {s.kind === 'launch' ? (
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
              <>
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
                    <button className="sub" onClick={() => link(false)}>
                      Include recent text turns <X />
                    </button>
                  )}
                  <textarea
                    ref={input}
                    rows={2}
                    maxLength={6000}
                    aria-label="Message GalileoX"
                    placeholder={
                      image
                        ? 'What would you like to know about this?'
                        : voice
                          ? 'Listening…'
                          : 'Ask GalileoX anything...'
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
                  <div className="toolbar">
                    <div className="row">
                      <div className="mode">
                        <button
                          className="modebtn"
                          disabled={!!image}
                          aria-expanded={menu}
                          onClick={() => toggle(!menu)}
                        >
                          <ModeIcon />
                          {image ? 'Ask' : mode}
                          <ChevronDown />
                        </button>
                        {menu && (
                          <div className="popup">
                            {modes.map(([name, I, sub]) => (
                              <button
                                key={name}
                                onClick={() => {
                                  choose(name)
                                  toggle(false)
                                  link(false)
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
                      </div>
                      <em />
                      <button className="point" onClick={point} disabled={busy || !!voice}>
                        <ScanLine />
                        Point & ask
                      </button>
                    </div>
                    <div className="row">
                      {!busy && (
                        <button
                          aria-label={voice ? 'Finish recording' : 'Voice input'}
                          className={'mic ' + (voice ? 'live' : '')}
                          onClick={listen}
                        >
                          {voice ? <Square /> : <Mic />}
                        </button>
                      )}
                      <button
                        className="send"
                        disabled={!!voice}
                        aria-label={busy ? 'Stop' : image ? 'Send to Google' : 'Send'}
                        onClick={() => (busy ? stop() : submit())}
                      >
                        {busy ? (
                          <Square />
                        ) : image ? (
                          <>
                            Send to Google <ArrowUp />
                          </>
                        ) : (
                          <ArrowUp />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
                {!reply && !image && (
                  <div className="suggestions">
                    {[
                      ['calculator', 'Open calculator'],
                      ['timer', 'Start a timer'],
                      ['note', 'Quick note'],
                    ].map(([id, label]) => {
                      const I = icons[id]
                      return (
                        <button
                          key={id}
                          disabled={!!voice}
                          className={id}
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
              </>
            )}
          </div>
        </main>
      )}
      <footer>
        <button onClick={() => settings('Shortcuts')}>
          <Keyboard /> Shortcuts
        </button>
        {timer.end && (
          <button className="sub" onClick={() => open('Timer')}>
            <Timer />
            {clock(timer.left)}
          </button>
        )}
        <div className="hints">
          <span>
            <kbd>/</kbd> Focus
          </span>
          <span>
            <kbd>Space</kbd> Hold to talk
          </span>
          <span>
            <kbd>Esc</kbd> Dismiss
          </span>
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
  ) : (
    <App />
  ),
)
