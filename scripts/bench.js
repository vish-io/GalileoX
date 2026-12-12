// No model, IPC, UI or OS work. Measures only the core hot path.
import { createSession } from '../core/session.js'
const agent = createSession({
  read: () => ({}),
  info: () => ({}),
  key: () => null,
  transport() {
    throw Error('Unexpected request')
  },
})
const times = []
for (let i = 0; i < 10200; i++) {
  const start = performance.now()
  const result = await agent.invoke('submit', { text: 'Open calculator' })
  if (result.tool !== 'calculator') throw Error('Unexpected result')
  if (i >= 200) times.push((performance.now() - start) * 1000)
}
times.sort((a, b) => a - b)
console.log('Local dispatch core only (µs), 10,000 trials:', {
  p50: times[4999],
  p95: times[9499],
  p99: times[9899],
})
