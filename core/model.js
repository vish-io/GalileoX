// Matches the published ggml-org/whisper.cpp models/README.md digest.
export const modelDigest = 'c78c86eb1a8faa21b369bcd33207cc90d64ae9df'
export async function loadModel() {
  const response = await fetch(
    'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.en.bin',
    { signal: AbortSignal.timeout(180000) },
  )
  if (!response.ok) throw Error('Voice model download failed. Check network access to Hugging Face.')
  const bytes = await response.arrayBuffer()
  await verifyModel(bytes)
  return bytes
}
export async function verifyModel(bytes) {
  const hash = await crypto.subtle.digest('SHA-1', bytes)
  if (Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('') !== modelDigest)
    throw Error('Voice model verification failed. Remove the model and try again.')
}
