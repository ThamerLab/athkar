import type { Recording } from './catalog'

const cacheName = 'listener-downloads-v1'

export async function loadDownload(recording: Recording) {
  if (!('caches' in window)) return null
  const cache = await caches.open(cacheName)
  const saved = await cache.match(recording.url, { ignoreVary: true })
  return saved ? saved.blob() : null
}

export async function deleteDownload(recording: Recording) {
  const cache = await caches.open(cacheName)
  await cache.delete(recording.url, { ignoreVary: true })
}

export async function download(recording: Recording, signal: AbortSignal, progress: (bytes: number) => void) {
  const response = await fetch(recording.url, { signal })
  const type = response.headers.get('Content-Type')?.split(';')[0]
  if (response.status !== 200 || !response.body || !type?.startsWith('audio/')) {
    throw new Error('Full audio response required')
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let bytes = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.length
      if (bytes > recording.bytes) throw new Error('Audio size exceeds published catalog')
      chunks.push(new Uint8Array(value))
      progress(bytes)
    }
  } finally { await reader.cancel().catch(() => {}) }
  if (bytes !== recording.bytes) throw new Error('Incomplete audio')
  signal.throwIfAborted()
  const blob = new Blob(chunks, { type })
  const cache = await caches.open(cacheName)
  await cache.put(recording.url, new Response(blob, { headers: { 'Content-Type': type } }))
  return blob
}
