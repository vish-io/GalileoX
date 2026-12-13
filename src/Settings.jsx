import React, { useState } from 'react'
import {
  Cloud,
  ShieldCheck,
  Mic,
  Keyboard,
  Download,
  Trash2,
  Pause,
  Play,
  Activity,
  Eye,
  AlertTriangle,
  ScanEye,
  Volume2,
} from 'lucide-react'
import { call } from './bridge'
import { getVoices, isSupported as ttsSupported, speak as ttsSpeak, setVoice, setRate } from './Speak'
export const pretty = (s) => s.replace('Control', 'Ctrl').replaceAll('+', ' + ')
export function Settings({ p, update, clear, initial, close }) {
  const [tab, select] = useState(initial || 'Providers'),
    [keys, set] = useState({}),
    [msg, show] = useState(''),
    [busy, wait] = useState(false),
    [confirm, ask] = useState(false)
  async function act(op, data, message = '') {
    show('')
    wait(true)
    try {
      const next = await call(op, data)
      update(op === 'test' ? await call('status') : next)
      show(message || next.text || '')
      if (op === 'reset') {
        clear()
        close()
      }
    } catch (e) {
      show(e.message)
    } finally {
      wait(false)
    }
  }
  const patch = (values) => act('settings', { ...p, ...values })
  return (
    <>
      <div className="tabs">
        {[
          ['Providers', Cloud],
          ['Voice', Mic],
          ['Shortcuts', Keyboard],
          ['Display', Eye],
          ['Privacy', ShieldCheck],
          ['Diagnostics', Activity],
        ].map(([t, I]) => (
          <button
            key={t}
            aria-pressed={t === tab}
            onClick={() => {
              select(t)
              show('')
            }}
          >
            <I />
            {t}
          </button>
        ))}
      </div>
      <fieldset disabled={busy}>
        {tab === 'Providers' && (
          <>
            <label className="spread">
              Enable cloud requests
              <input
                type="checkbox"
                checked={p.cloud}
                onChange={(e) => patch({ cloud: e.target.checked })}
              />
            </label>
            <small>
              Auto sends unmatched commands to Google Decision. For plans, the selected brain also
              receives your approved app names and IDs. Ask and Deep go directly to the brain.
              Screenshots go only to Google after preview. Provider charges and retention policies apply.
            </small>
            <label className="spread">
              Reasoning provider
              <select value={p.provider} onChange={(e) => patch({ provider: e.target.value })}>
                <option value="Google">Google · Gemini 3.5 Flash-Lite</option>
                <option value="Groq">Groq · GPT-OSS 120B</option>
              </select>
            </label>
            {['Google', 'Groq'].map((name) => (
              <div key={name} className="keybox">
                <strong>
                  {name} API key {p.keys[name] && '· Connected'}
                </strong>
                <div className="row">
                  <input
                    aria-label={name + ' API key'}
                    type="password"
                    autoComplete="off"
                    placeholder={p.keys[name] ? 'Enter replacement key' : 'Paste API key'}
                    value={keys[name] || ''}
                    onChange={(e) => set({ ...keys, [name]: e.target.value })}
                  />
                  <button
                    className="primary"
                    disabled={!keys[name]?.trim()}
                    onClick={() => {
                      act('key', { name, value: keys[name].trim() }, 'Key saved.')
                      set({ ...keys, [name]: '' })
                    }}
                  >
                    Save
                  </button>
                  {p.keys[name] && (
                    <>
                      <button className="sub" onClick={() => act('test', { name })}>
                        Test
                      </button>
                      <button
                        aria-label={'Disconnect ' + name}
                        onClick={() => act('key', { name, value: '' })}
                      >
                        <Trash2 />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
            <small>
              {p.secure
                ? 'Keys encrypted using OS storage.'
                : 'Keys stay in memory for this session only.'}{' '}
              Test sends a synthetic request even in local mode and may incur charges.
            </small>
            <label className="spread">
              Daily API limit ({p.calls} used)
              <input
                key={p.limit}
                type="number"
                min="1"
                max="10000"
                defaultValue={p.limit}
                onBlur={(e) => {
                  if (+e.target.value !== p.limit) patch({ limit: +e.target.value })
                }}
              />
            </label>
          </>
        )}
        {tab === 'Voice' && (
          <>
            <h3>Spoken responses</h3>
            <label className="spread">
              Speak answers aloud
              <input
                type="checkbox"
                checked={p.voiceOutput !== false}
                onChange={(e) => patch({ voiceOutput: e.target.checked })}
              />
            </label>
            <small>
              The companion speaks its answers back to you, like NUS. Uses your operating
              system's built-in voice — no key, no network. Say short acknowledgments like
              "On it." and "Looking." before processing.
            </small>
            {ttsSupported() && p.voiceOutput !== false && (
              <>
                <label className="spread">
                  Voice
                  <select
                    value={p.voiceName || ''}
                    onChange={(e) => {
                      setVoice(e.target.value)
                      patch({ voiceName: e.target.value })
                    }}
                  >
                    <option value="">System default</option>
                    {getVoices()
                      .filter((v) => /^en/i.test(v.lang))
                      .map((v) => (
                        <option key={v.name} value={v.name}>
                          {v.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="spread">
                  Speed ({p.voiceRate || 1}×)
                  <input
                    type="range"
                    min="0.5"
                    max="2"
                    step="0.1"
                    defaultValue={p.voiceRate || 1}
                    onBlur={(e) => {
                      setRate(+e.target.value)
                      patch({ voiceRate: +e.target.value })
                    }}
                  />
                </label>
                <button
                  className="sub"
                  onClick={() => ttsSpeak('Hello, I am GalileoX. I can speak my answers back to you.')}
                >
                  <Volume2 />
                  Test voice
                </button>
              </>
            )}
            <h3>Hands — act on screen</h3>
            <label className="spread">
              Enable Hands
              <input
                type="checkbox"
                checked={p.hands === true}
                onChange={(e) => patch({ hands: e.target.checked })}
              />
            </label>
            <small>
              Like NUS Companion Hands: the AI sees your screen and proposes clicks,
              typing and scrolling. Every action is reviewed before it runs — nothing
              happens without your approval. Never touches password fields or payments.
              {p.handsAvailable
                ? ' Available on this device.'
                : ' Requires the desktop app.'}
            </small>
            <h3>Dictation — type by voice</h3>
            <label className="spread">
              Enable dictation shortcut
              <input
                type="checkbox"
                checked={p.dictation === true}
                onChange={(e) => patch({ dictation: e.target.checked })}
              />
            </label>
            <small>
              Hold the dictation shortcut in any app with a text box, speak, press
              again — your words are typed where your cursor is. Like NUS Ctrl+Win.
              Works offline with the local speech model.
            </small>
            {p.dictation && (
              <label className="spread">
                Dictation shortcut
                <select
                  value={p.dictationShortcut || 'Super+Control+Space'}
                  onChange={(e) => patch({ dictationShortcut: e.target.value })}
                >
                  <option value="Super+Control+Space">Ctrl + Win + Space</option>
                  <option value="Super+Control+D">Ctrl + Win + D</option>
                  <option value="Super+Control+T">Ctrl + Win + T</option>
                </select>
              </label>
            )}
            <h3>On-device transcription</h3>
            <p>Whisper.cpp · Tiny English · 75 MiB</p>
            <small>
              Download the model from Hugging Face once. Speech is processed locally. Review the
              transcript in the composer before sending it. No microphone audio is uploaded.
            </small>
            <button className="primary" onClick={() => act(p.model ? 'removeModel' : 'download')}>
              {p.model ? (
                <>
                  <Trash2 />
                  Remove model
                </>
              ) : (
                <>
                  <Download />
                  Download voice model
                </>
              )}
            </button>
            <p>
              Click the mic to start or stop, or hold Space outside the text box. Recording stops after
              30 seconds. Escape discards it.
            </p>
            <button
              className="sub"
              onClick={async () => {
                try {
                  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
                  stream.getTracks().forEach((t) => t.stop())
                  show('Microphone available.')
                } catch {
                  show('Microphone unavailable. Check device permissions.')
                }
              }}
            >
              Check microphone
            </button>
          </>
        )}
        {tab === 'Shortcuts' && (
          <>
            {['shortcut', 'point', 'talk'].map((k) => (
              <label className="spread" key={k}>
                {k === 'shortcut' ? 'Show companion' : k === 'talk' ? 'Toggle voice' : 'Point & ask'}
                <select value={p[k]} onChange={(e) => patch({ [k]: e.target.value })}>
                  {[
                    'Control+Alt+Space',
                    'Control+Alt+P',
                    'Control+Alt+V',
                    'Control+Alt+G',
                    'Control+Shift+Space',
                    'Control+Shift+G',
                    'Control+Alt+K',
                  ].map((v) => (
                    <option value={v} key={v}>
                      {pretty(v)}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            {p.conflicts.length > 0 && (
              <small className="error">
                Unavailable: {p.conflicts.map(pretty).join(', ')}. Pick another combination.
              </small>
            )}
            <p>
              {p.desktop
                ? 'System shortcuts may be restricted by your desktop. The tray remains available.'
                : 'Browser preview shortcuts work inside this tab. Global shortcuts require the desktop app.'}
            </p>
            {[
              'Space · Hold to talk outside input fields',
              'Enter · Send',
              'Shift + Enter · New line',
              'Esc · Stop or dismiss',
            ].map((t) => (
              <small key={t}>{t}</small>
            ))}
          </>
        )}
        {tab === 'Privacy' && (
          <>
            <h3>{p.desktop ? 'Desktop' : 'Browser preview'} · v0.1.1</h3>
            <small>
              No telemetry. Session events, conversations and quick notes are cleared after 10 minutes of
              inactivity. App shortcuts and preferences stay on this device. Clearing local data cannot
              erase a provider’s records.
            </small>
            <button
              className="sub error"
              onClick={() => (confirm ? act('trust') : ask(true))}
            >
              <AlertTriangle />
              {confirm
                ? 'Confirm: disable cloud, cancel all work and pause'
                : 'Master switch · disable everything'}
            </button>
            <small>
              Instantly disables cloud requests, cancels pending work and pauses the companion. Local
              tools remain available after you resume.
            </small>
            <button className="sub" onClick={() => act('pause', { value: !p.paused })}>
              {p.paused ? <Play /> : <Pause />}
              {p.paused ? 'Resume' : 'Pause'} companion
            </button>
            <button
              className="sub"
              onClick={() => {
                clear()
                show('Session cleared.')
              }}
            >
              Clear session
            </button>
            <button className="sub error" onClick={() => (confirm ? act('reset') : ask(true))}>
              <Trash2 />
              {confirm ? 'Confirm removal of all settings, keys, model and shortcuts' : 'Reset GalileoX'}
            </button>
          </>
        )}
        {tab === 'Display' && (
          <>
            <h3>Accessibility</h3>
            <label className="spread">
              High contrast
              <input
                type="checkbox"
                checked={p.contrast}
                onChange={(e) => act('a11y', { contrast: e.target.checked, textSize: p.textSize })}
              />
            </label>
            <small>Switches to a high-contrast dark-on-light palette for readability.</small>
            <label className="spread">
              Text size
              <select
                value={p.textSize}
                onChange={(e) => act('a11y', { contrast: p.contrast, textSize: e.target.value })}
              >
                <option value="normal">Normal</option>
                <option value="large">Large</option>
                <option value="xl">Extra large</option>
              </select>
            </label>
            <small>Scales all text in the companion. Useful for high-DPI displays.</small>
          </>
        )}
        {tab === 'Diagnostics' && (
          <>
            <h3>System status</h3>
            <div className="diag-list">
              <div className="diag-item">
                <strong>Runtime</strong>
                <span>{p.desktop ? 'Desktop (Electron)' : 'Browser preview'}</span>
              </div>
              <div className="diag-item">
                <strong>Secure storage</strong>
                <span>{p.secure ? 'Encrypted (OS keychain)' : 'Session only'}</span>
              </div>
              <div className="diag-item">
                <strong>Speech model</strong>
                <span>{p.model ? 'Installed' : 'Not downloaded'}</span>
              </div>
              <div className="diag-item">
                <strong>Google</strong>
                <span>{p.keys.Google ? 'Connected' : 'Not set'}</span>
              </div>
              <div className="diag-item">
                <strong>Groq</strong>
                <span>{p.keys.Groq ? 'Connected' : 'Not set'}</span>
              </div>
              <div className="diag-item">
                <strong>Cloud requests</strong>
                <span>{p.cloud ? 'Enabled' : 'Disabled (local mode)'}</span>
              </div>
              <div className="diag-item">
                <strong>Daily calls</strong>
                <span>
                  {p.calls} / {p.limit}
                </span>
              </div>
              <div className="diag-item">
                <strong>Shortcuts</strong>
                <span>{p.conflicts.length ? `Conflict: ${p.conflicts.join(', ')}` : 'All registered'}</span>
              </div>
              <div className="diag-item">
                <strong>Hands</strong>
                <span>{p.hands ? 'Enabled' : 'Disabled'}</span>
              </div>
              <div className="diag-item">
                <strong>Dictation</strong>
                <span>{p.dictation ? 'Enabled' : 'Disabled'}</span>
              </div>
              <div className="diag-item">
                <strong>Apps</strong>
                <span>{p.targets.length} apps · {p.routines?.length || 0} routines</span>
              </div>
            </div>
            <small>
              This panel shows capability status only. No prompts, recordings or personal data are
              displayed.
            </small>
          </>
        )}
      </fieldset>
      {(msg || busy) && (
        <div className="notice" role="status">
          {busy ? 'Working…' : msg}
        </div>
      )}
    </>
  )
}
