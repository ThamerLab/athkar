export const entryPaths = ['/n/c', '/n/s', '/n', '/q/c', '/q/s', '/q', '/nfc'] as const
export type EntryPath = typeof entryPaths[number]
export const defaultDestination = '/play'
export const workerPaths = [...entryPaths, ...entryPaths.map(path => path + '/')]

export function entryPath(path: string): EntryPath | undefined {
  const normalized = path.replace(/\/$/, '')
  return entryPaths.find(entry => entry === normalized)
}

export function checkedDestination(input: unknown, origin: string, approvedOrigins: readonly string[] = []) {
  if (typeof input !== 'string' || input.includes('\\') || /[\u0000-\u0020\u007f]/.test(input)) return
  try {
    const internal = input.startsWith('/') && !input.startsWith('//')
    if (!internal && !input.startsWith('https://')) return
    const url = new URL(input, origin)
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
        (!internal && !approvedOrigins.includes(url.origin))) return
    let decoded = url.pathname
    while (decoded.includes('%')) {
      const next = decodeURIComponent(decoded)
      if (next === decoded) break
      decoded = next
    }
    if (/[/\\]{2}|\\|[\u0000-\u0020\u007f]/.test(decoded)) return
    const normalized = new URL(decoded, origin).pathname
    if (entryPath(normalized) || /^\/(admin|api|cdn-cgi|login|checkout|payment|pay)(\/|$)/i.test(normalized)) return
    return url.href
  } catch { return }
}

export function entryRedirect(request: Request, destination?: string, approvedOrigins: readonly string[] = []): Response | undefined {
  const url = new URL(request.url)
  if (!entryPath(url.pathname)) return
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' } })
  }
  url.protocol = 'https:'
  const location = checkedDestination(destination, url.origin, approvedOrigins) ?? new URL(defaultDestination, url.origin).href
  return new Response(null, { status: 302, headers: { Location: location, 'Cache-Control': 'no-store' } })
}
