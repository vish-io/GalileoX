// Sound cues — short motifs, 2-4 notes, one key, one timbre.
// Like NUS: never plays during mic live or speech.
// Uses Web Audio API to synthesize tones — no audio files needed.

let audioCtx = null
let enabled = true
let lastNoteTime = 0

function ctx() {
  if (!audioCtx) {
    try {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)()
    } catch {
      enabled = false
    }
  }
  return audioCtx
}

export function setSoundEnabled(val) {
  enabled = !!val
}

export function isSoundEnabled() {
  return enabled
}

// Play a single note with a soft sine timbre.
function note(freq, duration = 0.15, delay = 0, gain = 0.08) {
  if (!enabled) return
  const ac = ctx()
  if (!ac) return
  const now = ac.currentTime + delay
  const osc = ac.createOscillator()
  const env = ac.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(freq, now)
  // Soft attack, gentle decay — like a music box
  env.gain.setValueAtTime(0, now)
  env.gain.linearRampToValueAtTime(gain, now + 0.02)
  env.gain.exponentialRampToValueAtTime(0.001, now + duration)
  osc.connect(env)
  env.connect(ac.destination)
  osc.start(now)
  osc.stop(now + duration + 0.05)
}

// Note frequencies (C major pentatonic — always harmonious)
const NOTES = {
  C4: 261.63, D4: 293.66, E4: 329.63, G4: 392.00, A4: 440.00,
  C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880.00,
}

// Sound motifs — 2-4 notes each, one timbre (sine)
export const cues = {
  // When user starts talking / releases Enter
  listenStart: () => {
    note(NOTES.G4, 0.12, 0)
    note(NOTES.C5, 0.12, 0.08)
  },
  // When Knot starts working (got the query)
  working: () => {
    note(NOTES.E4, 0.1, 0)
    note(NOTES.G4, 0.1, 0.06)
    note(NOTES.A4, 0.15, 0.12)
  },
  // When answer is ready
  done: () => {
    note(NOTES.C5, 0.12, 0)
    note(NOTES.E5, 0.12, 0.08)
    note(NOTES.G5, 0.2, 0.16)
  },
  // Error
  error: () => {
    note(NOTES.E4, 0.18, 0, 0.06)
    note(NOTES.D4, 0.25, 0.12, 0.06)
  },
  // Step completed (in walkthrough/hands)
  step: () => {
    note(NOTES.A4, 0.1, 0)
  },
  // Approval needed
  approval: () => {
    note(NOTES.D4, 0.1, 0)
    note(NOTES.E4, 0.1, 0.08)
    note(NOTES.D4, 0.12, 0.16)
  },
  // Wake from sleep
  wake: () => {
    note(NOTES.C4, 0.08, 0)
    note(NOTES.E4, 0.08, 0.06)
    note(NOTES.G4, 0.08, 0.12)
    note(NOTES.C5, 0.2, 0.18)
  },
}

// Play a named cue, but only if not muted and mic/speech isn't active.
export function playCue(name, opts = {}) {
  if (!enabled) return
  // Never play during mic live or speech (NUS rule)
  if (opts.micLive || opts.speaking) return
  const cue = cues[name]
  if (!cue) return
  // Throttle — don't play more than once per 300ms
  const now = Date.now()
  if (now - lastNoteTime < 300) return
  lastNoteTime = now
  try {
    cue()
  } catch {}
}
