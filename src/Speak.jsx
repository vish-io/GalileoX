// Text-to-speech using the Web Speech API (built into Chromium/Electron).
// Mirrors NUS Companion: the app speaks its answers aloud, says short
// acknowledgments before processing, and can be interrupted mid-speech.

let voices = []
let preferred = null
let rate = 1.0

// Load available system voices. In Electron these are the OS's local
// TTS voices — no network, no key, nothing leaves the machine.
function load() {
  if (typeof speechSynthesis === 'undefined') return
  voices = speechSynthesis.getVoices() || []
  if (!preferred && voices.length) {
    // Prefer an English voice, ideally a natural-sounding one.
    preferred =
      voices.find((v) => /en[-_]US/i.test(v.lang) && /natural|google|samantha|zira|aria/i.test(v.name)) ||
      voices.find((v) => /^en/i.test(v.lang)) ||
      voices[0]
  }
}

if (typeof speechSynthesis !== 'undefined') {
  load()
  speechSynthesis.onvoiceschanged = load
}

export function getVoices() {
  return voices
}

export function setVoice(name) {
  preferred = voices.find((v) => v.name === name) || preferred
}

export function setRate(r) {
  rate = Math.max(0.5, Math.min(2, r))
}

export function isSupported() {
  return typeof speechSynthesis !== 'undefined'
}

export function isSpeaking() {
  return typeof speechSynthesis !== 'undefined' && speechSynthesis.speaking
}

// Stop any current speech immediately. Used when the user presses the
// talk key to interrupt — exactly like NUS "Cut it off."
export function stopSpeaking() {
  if (typeof speechSynthesis !== 'undefined') {
    speechSynthesis.cancel()
  }
}

// Speak text aloud. Returns a promise that resolves when done.
// If `interrupt` is true, cancels any current speech first.
export function speak(text, { interrupt = true, onEnd } = {}) {
  if (typeof speechSynthesis === 'undefined' || !text) {
    onEnd?.()
    return Promise.resolve()
  }
  if (interrupt) speechSynthesis.cancel()

  // Split very long text into sentences for more reliable synthesis.
  const sentences = text.match(/[^.!?\n]+[.!?\n]?/g) || [text]
  let i = 0

  return new Promise((resolve) => {
    const speakNext = () => {
      if (i >= sentences.length) {
        onEnd?.()
        resolve()
        return
      }
      const u = new SpeechSynthesisUtterance(sentences[i].trim())
      if (preferred) u.voice = preferred
      u.rate = rate
      u.pitch = 1
      u.onend = () => {
        i++
        speakNext()
      }
      u.onerror = () => {
        i++
        speakNext()
      }
      speechSynthesis.speak(u)
    }
    speakNext()
  })
}

// Short spoken acknowledgment before processing — like NUS "On it."
// "Looking.", "Sure, doing that." etc.
export function acknowledge(route) {
  const lines = {
    launch: 'On it.',
    insert: 'Sure, writing it.',
    plan: 'Sure, doing that.',
    answer: 'Looking.',
    show: 'Let me look.',
    search: 'Looking.',
    other: 'On it.',
  }
  const line = lines[route] || 'On it.'
  return speak(line, { interrupt: true })
}

// Small-talk responses — like NUS "thanks" → "Anytime."
const smallTalk = {
  thanks: 'Anytime.',
  thank: 'Anytime.',
  'good job': 'Thanks.',
  'that was fast': 'Happy to.',
  nice: 'Thanks.',
  cool: 'Thanks.',
  hello: 'Hi there.',
  hi: 'Hi there.',
  hey: 'Hi there.',
}

export function smallTalkResponse(text) {
  const lower = text.toLowerCase().trim()
  return smallTalk[lower] || null
}

// Initialize voice loading.
load()
