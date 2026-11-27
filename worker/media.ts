import type { Recording } from '../src/catalog.ts'

export interface StoredMedia { body: ReadableStream<Uint8Array>; size: number; httpMetadata?: { contentType?: string } }
export interface MediaBucket {
  get(key: string): Promise<StoredMedia | null>
  put(key: string, body: ArrayBuffer | ReadableStream<Uint8Array>, options: {
    httpMetadata: { contentType: string; cacheControl?: string }; onlyIf: { etagDoesNotMatch: string }
  }): Promise<unknown | null>
}

export const mediaLimit = 24 * 1024 * 1024
const keyPattern = /^audio\/[a-f0-9]{64}\.(mp3|wav|ogg)$/

export function mediaKey(url: string, origin?: string) {
  try {
    const parsed = new URL(url)
    const key = parsed.pathname.slice(1)
    return parsed.origin === origin && !parsed.search && !parsed.hash && keyPattern.test(key) ? key : undefined
  } catch { return undefined }
}

export async function stageMedia(request: Request, bucket: MediaBucket) {
  const types = new Map([['audio/mpeg', 'mp3'], ['audio/wav', 'wav'], ['audio/ogg', 'ogg']])
  const type = request.headers.get('Content-Type') ?? ''
  const extension = types.get(type)
  if (!extension || !request.body) return
  const reader = request.body.getReader()
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let size = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.length
      if (size > mediaLimit) return
      chunks.push(new Uint8Array(value))
    }
  } finally { await reader.cancel().catch(() => {}) }
  const audio = await new Blob(chunks).arrayBuffer()
  const bytes = new Uint8Array(audio)
  const prefix = new TextDecoder().decode(bytes.slice(0, 4))
  const wave = new TextDecoder().decode(bytes.slice(8, 12))
  const signature = extension === 'wav' ? prefix === 'RIFF' && wave === 'WAVE'
    : extension === 'ogg' ? prefix === 'OggS'
      : prefix.startsWith('ID3') || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
  if (!signature || size < 16) return
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', audio))
  const hash = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')
  const key = 'audio/' + hash + '.' + extension
  await bucket.put(key, audio, { httpMetadata: { contentType: type }, onlyIf: { etagDoesNotMatch: '*' } })
  return { key, bytes: size }
}

export async function promoteMedia(items: Recording[], origin?: string, staged?: MediaBucket, audio?: MediaBucket) {
  if (!items.length) return true
  if (!origin || !staged || !audio) return false
  const keys = new Set<string>()
  for (const item of items) {
    const key = mediaKey(item.url, origin)
    if (!key || !item.rightsReference) return false
    const source = await staged.get(key)
    if (!source || source.size !== item.bytes || !source.httpMetadata?.contentType) return false
    await source.body.cancel()
    keys.add(key)
  }
  for (const key of keys) {
    const source = await staged.get(key)
    if (!source?.httpMetadata?.contentType) return false
    const body = await new Response(source.body).arrayBuffer()
    await audio.put(key, body, { httpMetadata: { contentType: source.httpMetadata.contentType,
      cacheControl: 'public, max-age=31536000, immutable' }, onlyIf: { etagDoesNotMatch: '*' } })
  }
  return true
}
