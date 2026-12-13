import { loadModel, verifyModel } from '../core/model.js'
import { createSession } from '../core/session.js'
import { safeUrl } from '../core/policy.js'
export const native = !!window.galileo
function browser() {
  const keys = {},
    listeners = new Set(),
    cacheName = 'galileox-speech-v1',
    modelUrl = '/tiny.en.bin'
  let model = false,
    context
  const ready = Promise.resolve()
    .then(() => caches.open(cacheName))
    .then(async (c) => {
      model = !!(await c.match(modelUrl))
    })
    .catch(() => {})
  async function removeModel() {
    await context?.release()
    context = null
    model = false
    await window.caches?.delete(cacheName)
  }
  const engine = createSession({
    read() {
      try {
        return JSON.parse(localStorage.getItem('gx-prefs') || '{}')
      } catch {
        return {}
      }
    },
    write(p) {
      try {
        localStorage.setItem('gx-prefs', JSON.stringify(p))
      } catch {
        /* Storage denied: retain settings in memory only. */
      }
    },
    key: (name) => keys[name],
    setKey: (name, v) => (keys[name] = v),
    emit: (v) => listeners.forEach((fn) => fn(v)),
    info: () => ({ model, desktop: false, secure: false, conflicts: [], handsAvailable: false }),
    transport: async (url, opts) => {
      const res = await fetch(url, opts)
      // Ensure response.body is async-iterable; some environments (mocks)
      // return a body that doesn't support Symbol.asyncIterator.
      if (res.body && typeof res.body[Symbol.asyncIterator] !== 'function') {
        const text = await res.text()
        return new Response(text, {
          status: res.status,
          statusText: res.statusText,
          headers: res.headers,
        })
      }
      return res
    },
    removeModel,
    hands: async () => { throw Error('Hands requires the desktop app.') },
    draw: async () => {},
    clearDraw: async () => {},
    launch(t) {
      const tab = window.open('about:blank', '_blank')
      if (!tab) throw Error('Allow pop-ups to open this site.')
      tab.opener = null
      tab.location.replace(safeUrl(t.url))
    },
  })
  return {
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    async invoke(op, data) {
      if (op === 'submit' || op === 'approve') return engine.invoke(op, data)
      await ready
      if (op === 'removeModel') {
        await removeModel()
        return engine.status()
      }
      if (op === 'download') {
        const bytes = await loadModel()
        await (await caches.open(cacheName)).put(modelUrl, new Response(bytes))
        model = true
        return engine.status()
      }
      if (op === 'transcribe') {
        if (!context) {
          const speechPath = '/speech/index.js'
          const { initWhisper } = await import(/* @vite-ignore */ speechPath)
          const blob = await (await caches.match(modelUrl, { cacheName })).blob()
          await verifyModel(await blob.arrayBuffer())
          const url = URL.createObjectURL(blob)
          try {
            context = await initWhisper({ filePath: url, cacheModel: false, useGpu: false })
          } finally {
            URL.revokeObjectURL(url)
          }
        }
        return (
          await context.transcribeData(data, { language: 'en', temperature: 0 }).promise
        ).result.trim()
      }
      return engine.invoke(op, data)
    },
  }
}
export const bridge = window.galileo || browser()
export const call = (op, data) => bridge.invoke(op, data)
