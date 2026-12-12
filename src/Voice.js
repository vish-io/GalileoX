import { call } from './bridge'
// Decodes a bounded rolling snapshot. Partials are display-only, never commands.
export function record(onState, onText, onError) {
  let stream,
    ctx,
    clock,
    tick,
    closed = false,
    busy,
    frames = [],
    size = 0
  function close() {
    clearTimeout(clock)
    clearInterval(tick)
    stream?.getTracks().forEach((t) => t.stop())
    if (ctx?.state !== 'closed') ctx?.close()
  }
  function fail(e) {
    close()
    if (!closed) onError(e.message || 'Microphone unavailable.')
    closed = true
  }
  function snapshot() {
    const pcm = new Float32Array(size)
    let offset = 0
    for (const f of frames) {
      pcm.set(f, offset)
      offset += f.length
    }
    return pcm
  }
  async function stop(discard = false) {
    if (closed) return
    closed = true
    close()
    if (discard || !size) {
      onState('')
      return
    }
    onState('Transcribing')
    try {
      await busy
      const pcm = snapshot()
      frames = []
      if (!pcm.some((v) => Math.abs(v) > 0.008)) throw Error('No speech detected. Try again.')
      const text = await call('transcribe', pcm)
      if (!text) throw Error('No speech detected.')
      onText(text, true)
      onState('')
    } catch (e) {
      onError(e.message)
    }
  }
  onState('Connecting microphone')
  ;(async () => {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    })
    if (closed) {
      close()
      return
    }
    ctx = new AudioContext({ sampleRate: 16000 })
    await ctx.resume()
    if (closed) return
    const source = ctx.createMediaStreamSource(stream),
      node = ctx.createScriptProcessor(2048, 1, 1)
    node.onaudioprocess = (e) => {
      if (!closed && size < 480000) {
        const f = e.inputBuffer.getChannelData(0).slice()
        frames.push(f)
        size += f.length
      }
    }
    source.connect(node)
    node.connect(ctx.destination)
    stream.getAudioTracks()[0].onended = () => fail(Error('Microphone disconnected.'))
    onState('Listening')
    clock = setTimeout(() => stop(), 30000)
    tick = setInterval(() => {
      if (!busy && size > 16000)
        busy = call('transcribe', snapshot())
          .then((t) => {
            if (!closed) onText(t, false)
          })
          .catch(() => {})
          .finally(() => (busy = null))
    }, 2400)
  })().catch(fail)
  return stop
}
