import { admin, type AdminEnv } from './admin'
import { publishedCatalog } from './publication'
import { configuredDestination } from './link-config'
import { entryPath, entryRedirect } from './routes'

export default {
  async fetch(request: Request, env: AdminEnv & { LINK_ORIGINS?: string }): Promise<Response> {
    const path = new URL(request.url).pathname
    if (/^\/(admin|api\/admin)(\/|$)/.test(path)) {
      try { return await admin(request, env) } catch {
        return Response.json({ error: 'Administration is unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
      }
    }
    const entry = entryPath(path)
    if (entry) {
      const origins = env.LINK_ORIGINS?.split(',').map(origin => origin.trim()).filter(Boolean) ?? []
      const url = new URL(request.url)
      url.protocol = 'https:'
      const canResolve = request.method === 'GET' || request.method === 'HEAD'
      const destination = env.PUBLICATION && canResolve
        ? await configuredDestination(env.PUBLICATION, entry, url.origin, origins)
        : undefined
      return entryRedirect(request, destination, origins)!
    }
    if (request.method === 'GET' && new URL(request.url).pathname === '/catalog.json' && env.PUBLICATION) {
      const contents = await publishedCatalog(env.PUBLICATION)
      if (contents) return contents
    }
    return env.ASSETS.fetch(request)
  },
}
