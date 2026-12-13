import React, { useState } from 'react'
import {
  Check,
  Copy,
  ArrowUpRight,
  Trash2,
  Plus,
  Calculator,
  NotebookPen,
  Timer,
  Globe,
  AppWindow,
  Pause,
  Play,
  RotateCcw,
  Delete,
  Search,
  Sparkles,
  Workflow,
  X,
} from 'lucide-react'
import { call } from './bridge'
import { calculate } from '../core/policy'
export const icons = {
  calculator: Calculator,
  note: NotebookPen,
  timer: Timer,
  site: Globe,
  app: AppWindow,
}
export function CopyButton({ text }) {
  const [label, set] = useState('Copy')
  return (
    <button
      className="sub"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          set('Copied')
        } catch {
          set('Select text to copy')
        }
        setTimeout(() => set('Copy'), 1800)
      }}
    >
      {label === 'Copied' ? <Check /> : <Copy />}
      {label}
    </button>
  )
}
export function CalculatorPanel() {
  const [value, set] = useState(''),
    [error, err] = useState('')
  function press(v) {
    err('')
    if (v === '=') {
      try {
        set(String(calculate(value)))
      } catch (e) {
        err(e.message)
      }
    } else set(v === 'C' ? '' : v === '←' ? value.slice(0, -1) : (value + v).slice(0, 200))
  }
  return (
    <>
      <input
        className="display"
        autoFocus
        aria-label="Expression"
        placeholder="0"
        value={value}
        onChange={(e) => {
          set(e.target.value)
          err('')
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') press('=')
        }}
      />
      {error && <small>{error}</small>}
      <div className="keys">
        {[
          'C', '(', ')', '/', '7', '8', '9', '*', '4', '5', '6', '-', '1', '2', '3', '+', '←',
          '0', '.', '=',
        ].map((k) => (
          <button className={k === '=' ? 'primary' : ''} key={k} onClick={() => press(k)}>
            {k === '←' ? <Delete /> : k === '*' ? '×' : k === '/' ? '÷' : k}
          </button>
        ))}
      </div>
    </>
  )
}
export const clock = (seconds) =>
  [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, '0')).join(':')
export function TimerPanel({ timer, setTimer }) {
  const { left, end } = timer
  return (
    <>
      <div className="clock">{clock(left)}</div>
      <div className="row center">
        {!end &&
          [1, 5, 15, 25].map((m) => (
            <button key={m} className="sub" onClick={() => setTimer({ left: m * 60 })}>
              {m} min
            </button>
          ))}
      </div>
      <div className="row center">
        <button
          className="primary"
          onClick={() =>
            setTimer(end ? { left } : { left: left || 300, end: Date.now() + (left || 300) * 1000 })
          }
        >
          {end ? <Pause /> : <Play />}
          {end ? 'Pause' : 'Start'}
        </button>
        <button className="sub" onClick={() => setTimer({ left: 300 })}>
          <RotateCcw />
          Reset
        </button>
      </div>
    </>
  )
}
function AliasTags({ target, update }) {
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  return (
    <div className="aliases">
      {target.aliases?.map((a) => (
        <span key={a} className="tag">
          {a}
          <button
            aria-label={'Remove alias ' + a}
            onClick={async () => {
              try {
                update(await call('removeAlias', { id: target.id, name: a }))
              } catch (e) {
                setError(e.message)
              }
            }}
          >
            <X />
          </button>
        </span>
      ))}
      {adding ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            try {
              update(await call('alias', { id: target.id, name: name.trim() }))
              setAdding(false)
              setName('')
              setError('')
            } catch (e) {
              setError(e.message)
            }
          }}
        >
          <input
            autoFocus
            placeholder="alias name"
            maxLength={32}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <button className="sub" type="submit">
            <Check />
          </button>
          <button className="sub" type="button" onClick={() => setAdding(false)}>
            <X />
          </button>
        </form>
      ) : (
        target.kind !== 'tool' && (
          <button className="sub tag-add" onClick={() => setAdding(true)}>
            <Plus />
            alias
          </button>
        )
      )}
      {error && <small className="error">{error}</small>}
    </div>
  )
}
function Discovery({ update }) {
  const [results, setResults] = useState(null)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [added, setAdded] = useState({})
  const [error, setError] = useState('')
  async function scan() {
    setBusy(true)
    setError('')
    try {
      setResults(await call('discover'))
      setAdded({})
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  async function approveAll() {
    setBusy(true)
    setError('')
    try {
      const toApprove = filtered.slice(0, 20).map((a) => ({ name: a.name, path: a.path }))
      await call('approveAll', { apps: toApprove })
      setAdded(Object.fromEntries(toApprove.map((a) => [a.path, true])))
      update(await call('status'))
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  const filtered = (results || []).filter((a) =>
    a.name.toLowerCase().includes(query.toLowerCase()),
  )
  return (
    <div className="panel discover">
      <div className="row center">
        <button className="sub" onClick={scan} disabled={busy}>
          <Sparkles />
          {busy ? 'Scanning…' : results ? 'Scan again' : 'Discover installed apps'}
        </button>
        {results && filtered.length > 0 && (
          <button className="primary" onClick={approveAll} disabled={busy}>
            <Check />
            Approve all ({Math.min(filtered.length, 20)})
          </button>
        )}
      </div>
      {error && <small className="error">{error}</small>}
      {results && (
        <>
          <input
            placeholder={`Search ${results.length} apps…`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {filtered.length === 0 ? (
            <small>No apps found {query ? 'for this search' : 'on this device'}.</small>
          ) : (
            <div className="list compact">
              {filtered.slice(0, 40).map((a) => (
                <div className="item" key={a.path}>
                  <span className="badge app">
                    <AppWindow />
                  </span>
                  <div className="grow">
                    <strong>{a.name}</strong>
                    <small className="truncate">{a.path}</small>
                  </div>
                  {added[a.path] ? (
                    <span className="tag">
                      <Check /> Added
                    </span>
                  ) : (
                    <button
                      className="sub"
                      onClick={async () => {
                        try {
                          await call('add', { name: a.name, path: a.path })
                          setAdded((p) => ({ ...p, [a.path]: true }))
                          update(await call('status'))
                        } catch (e) {
                          setError(e.message)
                        }
                      }}
                    >
                      <Plus />
                      Approve
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}
function Routines({ p, update, submit }) {
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState([])
  const [error, setError] = useState('')
  const apps = p.targets.filter((t) => t.kind !== 'tool')
  function toggle(id) {
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  }
  const filtered = apps.filter((a) => a.name.toLowerCase().includes(query.toLowerCase()))
  return (
    <div className="panel routines">
      <div className="heading compact">
        <h3>
          <Workflow /> Routines
        </h3>
        <button className="sub" onClick={() => setAdding(!adding)}>
          {adding ? 'Cancel' : (
            <>
              <Plus /> New routine
            </>
          )}
        </button>
      </div>
      {p.routines?.length > 0 ? (
        <div className="list compact">
          {p.routines.map((r) => {
            const names = r.targetIds
              .map((id) => p.targets.find((t) => t.id === id)?.name)
              .filter(Boolean)
            return (
              <div className="item" key={r.id}>
                <span className="badge">
                  <Workflow />
                </span>
                <div className="grow">
                  <strong>{r.name}</strong>
                  <small>{names.join(' + ')}</small>
                </div>
                <button
                  aria-label={'Run ' + r.name}
                  onClick={() => submit(r.name, 'Auto')}
                >
                  <ArrowUpRight />
                </button>
                <button
                  aria-label={'Remove routine ' + r.name}
                  onClick={async () => {
                    update(await call('removeRoutine', { id: r.id }))
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            )
          })}
        </div>
      ) : (
        <small>
          Type a routine name to launch multiple apps at once. Try “when I say coding, open Docs and
          Calculator”.
        </small>
      )}
      {adding && (
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            try {
              const actions = selected.map((id) => apps.find((a) => a.id === id).name)
              update(await call('routine', { name: name.trim(), actions }))
              setAdding(false)
              setName('')
              setSelected([])
              setError('')
            } catch (e) {
              setError(e.message)
            }
          }}
        >
          <input
            placeholder="Routine name (e.g. start coding)"
            maxLength={32}
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <input
            placeholder="Search apps to include…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {filtered.slice(0, 12).map((a) => (
            <label className="spread" key={a.id}>
              {a.name}
              <input
                type="checkbox"
                checked={selected.includes(a.id)}
                onChange={() => toggle(a.id)}
              />
            </label>
          ))}
          {selected.length < 2 && <small>Select at least two apps.</small>}
          {error && <small className="error">{error}</small>}
          <button className="primary" disabled={selected.length < 2 || !name.trim()}>
            Save routine
          </button>
        </form>
      )}
    </div>
  )
}
export function Apps({ p, update, submit }) {
  const [add, set] = useState(false),
    [kind, choose] = useState('site'),
    [name, n] = useState(''),
    [url, u] = useState(''),
    [error, err] = useState(''),
    [search, setSearch] = useState('')
  const filtered = p.targets.filter((t) =>
    t.name.toLowerCase().includes(search.toLowerCase()) ||
    t.aliases?.some((a) => a.toLowerCase().includes(search.toLowerCase())),
  )
  return (
    <section className="page">
      <div className="heading">
        <div>
          <h2>Apps & sites</h2>
          <p>Say or type “Open” followed by a name or alias.</p>
        </div>
        <button className="primary" onClick={() => set(!add)}>
          {add ? 'Cancel' : (
            <>
              <Plus />
              Add shortcut
            </>
          )}
        </button>
      </div>
      {add && (
        <form
          className="panel"
          onSubmit={async (e) => {
            e.preventDefault()
            try {
              update(await call('add', { name, url: kind === 'site' ? url : '' }))
              set(false)
              n('')
              u('')
              err('')
            } catch (e) {
              err(e.message)
            }
          }}
        >
          <div className="row">
            <select aria-label="Type" value={kind} onChange={(e) => choose(e.target.value)}>
              <option value="site">Website</option>
              {p.desktop && <option value="app">Application</option>}
            </select>
            <input
              placeholder="Shortcut name"
              maxLength={32}
              required
              value={name}
              onChange={(e) => n(e.target.value)}
            />
          </div>
          {kind === 'site' ? (
            <input
              type="url"
              pattern="https://.*"
              placeholder="https://example.com"
              required
              value={url}
              onChange={(e) => u(e.target.value)}
            />
          ) : (
            <small>Choose an installed app you trust. It will launch without arguments.</small>
          )}
          <small>Exact “Open” commands launch this target without another prompt.</small>
          {error && <small className="error">{error}</small>}
          <button className="primary">
            {kind === 'app' ? 'Choose application' : 'Approve shortcut'}
          </button>
        </form>
      )}
      {p.desktop && <Discovery update={update} />}
      <input
        className="search"
        placeholder="Search shortcuts and aliases…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        aria-label="Search shortcuts"
      />
      <div className="panel list">
        {filtered.map((t) => {
          const Icon = icons[t.id] || icons[t.kind]
          return (
            <div className="item" key={t.id}>
              <span className={'badge ' + t.id}>
                <Icon />
              </span>
              <div className="grow">
                <strong>{t.name}</strong>
                <small>{t.url || t.path || 'Built-in tool'}</small>
                <AliasTags target={t} update={update} />
              </div>
              {t.kind !== 'tool' && (
                <button
                  aria-label={'Remove ' + t.name}
                  onClick={async () => update(await call('remove', { id: t.id }))}
                >
                  <Trash2 />
                </button>
              )}
              <button aria-label={'Open ' + t.name} onClick={() => submit('Open ' + t.name, 'Auto')}>
                <ArrowUpRight />
              </button>
            </div>
          )
        })}
      </div>
      <Routines p={p} update={update} submit={submit} />
      {!p.desktop && (
        <small>Browser preview · Install the desktop app to discover native applications.</small>
      )}
    </section>
  )
}
export function Activity({ p, clear }) {
  return (
    <section className="page">
      <div className="heading">
        <div>
          <h2>Activity</h2>
          <p>Session events only. No prompts or recordings.</p>
        </div>
        <button disabled={!p.activity.length} className="sub" onClick={clear}>
          <Trash2 />
          Clear
        </button>
      </div>
      <div className="panel list">
        <div className="item">
          <strong className="grow">Daily API calls · UTC</strong>
          <b>
            {p.calls} / {p.limit}
          </b>
        </div>
        {p.activity.length ? (
          p.activity.map((a, i) => (
            <div className="item" key={i}>
              <span className="grow">
                <strong>{a.title}</strong>
                <small>
                  {a.provider} · {new Date(a.at).toLocaleTimeString()}
                </small>
              </span>
              <small>
                {a.tokens != null ? `${a.tokens} tokens · ` : ''}
                {a.firstText != null ? `First text ${a.firstText} ms · ` : ''}
                {a.ms} ms
              </small>
            </div>
          ))
        ) : (
          <p className="empty">No activity yet. Run a command to see it here.</p>
        )}
      </div>
    </section>
  )
}
