import { accessSession, admin, type AdminEnv } from './admin.ts'
import { publishedCatalog } from './publication.ts'
import { configuredDestination } from './link-config.ts'
import { entryPath, entryRedirect } from './routes.ts'

export default {
  async fetch(request: Request, env: AdminEnv & { PRIVATE_PREVIEW?: string; PREVIEW_AUDIENCE?: string }): Promise<Response> {
    if (env.PRIVATE_PREVIEW === '1') {
      const authenticated = env.ACCESS_ISSUER && env.PREVIEW_AUDIENCE &&
        await accessSession(request, env.ACCESS_ISSUER, env.PREVIEW_AUDIENCE)
      if (!authenticated) return new Response('Private preview', {
        status: 401, headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' },
      })
      if (new URL(request.url).pathname === '/sw.js') {
        return new Response(null, { status: 404, headers: { 'Cache-Control': 'private, no-store' } })
      }
      const response = await handle(request, env)
      const preview = new Response(response.body, response)
      preview.headers.set('Cache-Control', 'private, no-store')
      preview.headers.set('X-Robots-Tag', 'noindex, nofollow')
      return preview
    }
    return handle(request, env)
  },
}

async function handle(request: Request, env: AdminEnv) {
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
}
