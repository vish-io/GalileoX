import { parentPort, workerData } from 'node:worker_threads'
import { initWhisper } from '@fugood/whisper.node'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
const hash = createHash('sha1')
  .update(await readFile(workerData.path))
  .digest('hex')
if (hash !== workerData.hash) throw Error('Invalid model')
const context = await initWhisper({ filePath: workerData.path, useGpu: false }, 'default')
parentPort.on('message', async (pcm) => {
  try {
    const { promise } = context.transcribeData(pcm, { language: 'en', temperature: 0, maxThreads: 4 })
    const { result } = await promise
    parentPort.postMessage({ text: result.trim() })
  } catch {
    parentPort.postMessage({ error: 'Transcription failed. Try a shorter command.' })
  }
})
