import { createRemoteJWKSet, jwtVerify } from 'jose'
import { emptyCatalog, validateCatalog, type Catalog } from '../src/catalog.ts'
import { defaultProducts, validProducts } from '../src/site.ts'
import type { PublicationBucket } from './publication.ts'

import { mediaKey, promoteMedia, stageMedia, type MediaBucket } from './media.ts'
import { checkedDestination, entryPath, entryPaths } from './routes.ts'

type Row = { id: string; status: string; author: string; reviewer: string | null; private_key: string; public_key: string | null }
interface Statement {
  bind(...values: unknown[]): Statement
  first<T>(): Promise<T | null>
  all<T>(): Promise<{ results: T[] }>
  run(): Promise<{ meta: { changes: number } }>
}
interface Database {
  prepare(sql: string): Statement
  batch(statements: Statement[]): Promise<unknown>
}
interface BucketObject { etag: string; json(): Promise<unknown> }
interface Bucket extends PublicationBucket {
  get(key: string): Promise<BucketObject | null>
  put(key: string, value: string, options?: { onlyIf?: { etagMatches?: string; etagDoesNotMatch?: string } }): Promise<unknown | null>
}
export interface AdminEnv {
  DB?: Database
  DRAFTS?: Bucket
  PUBLICATION?: Bucket
  ACCESS_ISSUER?: string
  ACCESS_AUDIENCE?: string
  ADMIN_ORIGIN?: string
  AUDIO_ORIGIN?: string
  MEDIA_STAGING?: MediaBucket
  AUDIO?: MediaBucket
  LINK_ORIGINS?: string
  DISTRIBUTION_ORIGIN?: string
  ASSETS: { fetch(request: Request): Promise<Response> }
}

const noStore = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
const keys = new Map<string, ReturnType<typeof createRemoteJWKSet>>()
const pointerKey = 'catalog/current.json'
const validId = /^[a-zA-Z0-9_-]{1,80}$/
const allowedRoles = new Set(['owner', 'editor', 'reviewer', 'store_manager'])

function reply(status: number, value: unknown) {
  return Response.json(value, { status, headers: noStore })
}

export async function accessSession(request: Request, issuer: string, audience: string) {
  const token = request.headers.get('Cf-Access-Jwt-Assertion')
  if (!token) return null
  try {
    const base = new URL(issuer)
    if (base.protocol !== 'https:' || base.origin !== issuer) return null
    let jwks = keys.get(issuer)
    if (!jwks) {
      jwks = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', base))
      keys.set(issuer, jwks)
    }
    const { payload } = await jwtVerify(token, jwks, {
      issuer, audience, algorithms: ['RS256'], requiredClaims: ['exp', 'sub'],
    })
    return payload.sub ? { subject: payload.sub, issuedAt: payload.iat ?? 0 } : null
  } catch { return null }
}

async function readJSON(request: Request, limit: number): Promise<unknown> {
  if (!request.body || request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return null
  const reader = request.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let length = 0
  let body = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      length += value.length
      if (length > limit) return null
      body += decoder.decode(value, { stream: true })
    }
    return JSON.parse(body + decoder.decode())
  } catch { return null }
  finally { await reader.cancel().catch(() => {}) }
}

async function readCatalog(request: Request) {
  const result = await readJSON(request, 256 * 1024)
  return validateCatalog(result) && validId.test(result.version) ? result : null
}

export async function admin(request: Request, env: AdminEnv) {
  const { DB: db, DRAFTS: drafts, PUBLICATION: publication, ACCESS_ISSUER: issuer,
    ACCESS_AUDIENCE: audience, ADMIN_ORIGIN: adminOrigin } = env
  const path = new URL(request.url).pathname
  if (!db || !drafts || !publication || !issuer || !audience || !adminOrigin) {
    return reply(503, { error: 'Administration is unavailable' })
  }
  const session = await accessSession(request, issuer, audience)
  if (!session) return reply(401, { error: 'Authentication required' })
  const { subject } = session
  const query = await db.prepare('SELECT role FROM roles WHERE subject = ?').bind(subject).all<{ role: string }>()
  const roles = query.results.map(row => row.role).filter(role => allowedRoles.has(role))
  const owner = roles.includes('owner')
  if (!roles.length) return reply(403, { error: 'Role required' })

  if (request.method === 'GET' && /^\/admin(?:\/|$)/.test(path)) {
    const asset = await env.ASSETS.fetch(request)
    const response = new Response(asset.body, asset)
    for (const [name, value] of Object.entries(noStore)) response.headers.set(name, value)
    return response
  }
  const isEditor = owner || roles.includes('editor')
  const isReviewer = owner || roles.includes('reviewer')
  const links = '/api/admin/links'
  const batches = '/api/admin/batches'
  const sameOriginWrite = request.method === 'POST' && request.headers.get('Origin') === adminOrigin &&
    request.headers.get('X-Admin-Request') === '1'
  const audit = (action: string, id: string) => db.prepare(
    'INSERT INTO audit_log (actor, action, entity_id) VALUES (?, ?, ?)',
  ).bind(subject, action, id)

  const batchAction = /^\/api\/admin\/batches\/([\w-]{1,80})\/(approve|lock)$/.exec(path)
  if (batchAction) {
    if (!owner || !sameOriginWrite || !env.DISTRIBUTION_ORIGIN || session.issuedAt < Math.floor(Date.now() / 1000) - 300) {
      return reply(403, { error: 'Owner reauthentication and approved distribution origin required' })
    }
    const [, id, operation] = batchAction
    const row = await db.prepare('SELECT final_url, approved_at, locked_at, inspection FROM manufacturing_batches WHERE id = ?')
      .bind(id).first<{ final_url: string; approved_at: string | null; locked_at: string | null; inspection: string }>()
    if (!row || new URL(row.final_url).origin !== env.DISTRIBUTION_ORIGIN || !row.inspection?.trim() ||
        row.locked_at || (operation === 'lock') !== Boolean(row.approved_at)) {
      return reply(409, { error: 'Batch is not eligible' })
    }
    const update = operation === 'approve'
      ? 'UPDATE manufacturing_batches SET approved_at = CURRENT_TIMESTAMP WHERE id = ? AND approved_at IS NULL'
      : 'UPDATE manufacturing_batches SET locked_at = CURRENT_TIMESTAMP WHERE id = ? AND approved_at IS NOT NULL AND locked_at IS NULL'
    await db.batch([db.prepare(update).bind(id), audit(operation === 'approve' ? 'batch_approved' : 'batch_lock_recorded', id)])
    return reply(200, { id })
  }
  if (path === links || path === batches) {
    if (!owner) return reply(403, { error: 'Owner role required' })
    const linkPointer = await publication.get('links/current.json')
    const linkDocument = await linkPointer?.json() as { routes?: Record<string, string>; previous?: Record<string, string> } | undefined
    const routes = linkDocument?.routes ?? {}
    if (request.method === 'GET') {
      const result = path === links
        ? { routes: entryPaths.map(route => ({ path: route, destination: routes[route] ?? '/play' })) }
        : { batches: (await db.prepare('SELECT * FROM manufacturing_batches ORDER BY id DESC LIMIT 100').all()).results }
      return reply(200, result)
    }
    if (!sameOriginWrite) return reply(403, { error: 'Request rejected' })
    if (Number(request.headers.get('Content-Length') ?? 0) > 8192) return reply(413, { error: 'Request too large' })
    const input = await readJSON(request, 8192)
    if (!input || typeof input !== 'object') return reply(400, { error: 'Invalid value' })
    const data = input as Record<string, unknown>
    if (path === links) {
      if (session.issuedAt < Math.floor(Date.now() / 1000) - 300) return reply(428, { error: 'Sign in again before changing routes' })
      const route = typeof data.path === 'string' && entryPath(data.path)
      const allowed = env.LINK_ORIGINS?.split(',').map(value => value.trim()).filter(Boolean)
      const destination = data.restore === true && route ? linkDocument?.previous?.[route] ?? '/play' : data.destination
      if (!route || !checkedDestination(destination, adminOrigin, allowed)) return reply(400, { error: 'Invalid destination' })
      const updated = await publication.put('links/current.json', JSON.stringify({
        routes: { ...routes, [route]: destination }, previous: routes,
      }), { onlyIf: linkPointer ? { etagMatches: linkPointer.etag } : { etagDoesNotMatch: '*' } })
      if (!updated) return reply(409, { error: 'Route changed concurrently' })
      await db.batch([
        db.prepare("UPDATE link_routes SET destination = ?, current_version = current_version + 1, updated_at = CURRENT_TIMESTAMP WHERE path = ?").bind(destination, route),
        db.prepare("INSERT INTO link_route_versions (path, version, destination, actor) SELECT path, current_version, destination, ? FROM link_routes WHERE path = ?").bind(subject, route),
        audit('route_changed', route),
      ])
      return reply(200, { path: route })
    }
    const { supplier, product, quantity, design, inspection } = data
    if (typeof supplier !== 'string' || !supplier.trim() || supplier.length > 150 ||
        typeof design !== 'string' || !validId.test(design) ||
        typeof quantity !== 'number' || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100000 ||
        (product !== 'hanger' && product !== 'sticker') ||
        typeof inspection !== 'string' || inspection.length > 1000) return reply(400, { error: 'Invalid batch' })
    const suffix = product === 'hanger' ? 'c' : 's'
    const distribution = env.DISTRIBUTION_ORIGIN ?? adminOrigin
    const id = crypto.randomUUID()
    await db.batch([
      db.prepare("INSERT INTO manufacturing_batches (id, supplier, product, quantity, final_url, qr_url, design_version, inspection) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(id, supplier, product, quantity, new URL('/n/' + suffix, distribution).href,
          new URL('/q/' + suffix, distribution).href, design, inspection),
      audit('batch_created', id),
    ])
    return reply(201, { id })
  }

  if (path === '/api/admin/media') {
    if (!sameOriginWrite || !isEditor) return reply(403, { error: 'Editor role required' })
    if (!env.MEDIA_STAGING || !env.AUDIO_ORIGIN) return reply(503, { error: 'Media storage is unavailable' })
    const recorded = await stageMedia(request, env.MEDIA_STAGING)
    if (!recorded) return reply(400, { error: 'Invalid audio' })
    await audit('recording_staged', recorded.key).run()
    return reply(201, { ...recorded, url: new URL('/' + recorded.key, env.AUDIO_ORIGIN).href })
  }
  async function saveDraft(catalog: Catalog) {
    const buckets = { db: env.DB!, drafts: env.DRAFTS! }
    const key = 'catalog/drafts/' + catalog.version + '.json'
    const created = await buckets.drafts.put(key, JSON.stringify(catalog), { onlyIf: { etagDoesNotMatch: '*' } })
    if (!created) {
      const existing = await buckets.drafts.get(key)
      if (!existing || JSON.stringify(await existing.json()) !== JSON.stringify(catalog)) {
        return reply(409, { error: 'Version already exists' })
      }
    }
    const existingRow = await buckets.db.prepare('SELECT author FROM content_versions WHERE id = ?')
      .bind(catalog.version).first<{ author: string }>()
    if (existingRow) return reply(existingRow.author === subject ? 200 : 409, { id: catalog.version })
    await buckets.db.batch([
      buckets.db.prepare("INSERT INTO content_versions (id, status, private_key, author) VALUES (?, 'draft', ?, ?)").bind(catalog.version, key, subject),
      audit('draft_created', catalog.version),
    ])
    return reply(201, { id: catalog.version })
  }

  if (path === '/api/admin/products') {
    if (!owner && !roles.includes('store_manager')) return reply(403, { error: 'Store role required' })
    const pointer = await (await publication.get(pointerKey))?.json() as { current?: string } | undefined
    let base: Catalog = emptyCatalog
    if (pointer?.current) {
      const row = await db.prepare('SELECT private_key FROM content_versions WHERE id = ?')
        .bind(pointer.current).first<{ private_key: string }>()
      const stored = row && await (await drafts.get(row.private_key))?.json()
      if (!validateCatalog(stored)) return reply(409, { error: 'Active draft source unavailable' })
      base = stored
    }
    if (request.method === 'GET') return reply(200, { products: base.products ?? defaultProducts, base: base.version })
    if (!sameOriginWrite) return reply(403, { error: 'Request rejected' })
    const update = await readJSON(request, 128 * 1024) as { base?: unknown; products?: unknown } | null
    if (!update || update.base !== base.version || !validProducts(update.products)) return reply(409, { error: 'Invalid or outdated catalog' })
    return saveDraft({ ...base, version: 'store-' + crypto.randomUUID(), products: update.products })
  }

  if (!isEditor && !isReviewer) return reply(403, { error: 'Content role required' })
  if (request.method === 'GET' && path === '/api/admin/releases') {
    const result = await db.prepare('SELECT id, status FROM content_versions ORDER BY created_at DESC LIMIT 100').all()
    return reply(200, { releases: result.results })
  }
  const preview = /^\/api\/admin\/releases\/([\w-]{1,80})$/.exec(path)
  if (request.method === 'GET' && preview) {
    const row = await db.prepare('SELECT private_key FROM content_versions WHERE id = ?').bind(preview[1]).first<{ private_key: string }>()
    const content = row && await drafts.get(row.private_key)
    return content ? reply(200, await content.json()) : reply(404, { error: 'Draft unavailable' })
  }
  if (!sameOriginWrite) {
    return reply(403, { error: 'Request rejected' })
  }


  if (path === '/api/admin/releases') {
    const catalog = await readCatalog(request)
    if (!catalog || catalog.recordings.some(item => !item.rightsReference || !mediaKey(item.url, env.AUDIO_ORIGIN))) {
      return reply(400, { error: 'Invalid catalog or missing recording rights reference' })
    }
    if (!isEditor) return reply(403, { error: 'Editor role required for a complete site release' })
    return saveDraft(catalog)
  }

  const action = /^\/api\/admin\/releases\/([\w-]{1,80})\/(review|publish|restore)$/.exec(path)
  if (!action) return reply(404, { error: 'Unknown action' })
  const [, id, command] = action
  const row = await db.prepare('SELECT * FROM content_versions WHERE id = ?').bind(id).first<Row>()
  if (!row) return reply(404, { error: 'Unknown release' })
  if (command === 'review') {
    if (!isReviewer || row.author === subject) return reply(403, { error: 'Independent reviewer required' })
    if (row.status !== 'draft') return reply(409, { error: 'Release is not a draft' })
    await db.batch([
      db.prepare("INSERT INTO audit_log (actor, action, entity_id) SELECT ?, 'reviewed', id FROM content_versions WHERE id = ? AND status = 'draft'").bind(subject, id),
      db.prepare("UPDATE content_versions SET status = 'reviewed', reviewer = ? WHERE id = ? AND status = 'draft'").bind(subject, id),
    ])
    return reply(200, { id })
  }
  if (!owner) return reply(403, { error: 'Owner role required' })
  if (command === 'publish' && !['reviewed', 'published'].includes(row.status) ||
      command === 'restore' && row.status !== 'published') {
    return reply(409, { error: 'Release is not eligible' })
  }

  const key = 'catalog/versions/' + id + '.json'
  const source = await drafts.get(row.private_key)
  const catalog = await source?.json()
  if (!validateCatalog(catalog) || catalog.version !== id) return reply(409, { error: 'Invalid stored draft' })
  if (catalog.recordings.length && !await promoteMedia(catalog.recordings, env.AUDIO_ORIGIN, env.MEDIA_STAGING, env.AUDIO)) {
    return reply(409, { error: 'Recording rights or staged audio unavailable' })
  }
  const serialized = JSON.stringify({ ...catalog, recordings: catalog.recordings.map(({ rightsReference, ...publicFields }) => publicFields) })
  await publication.put(key, serialized, { onlyIf: { etagDoesNotMatch: '*' } })
  const stored = await publication.get(key)
  if (!stored || JSON.stringify(await stored.json()) !== serialized) return reply(409, { error: 'Public release mismatch' })
  await db.batch([
    db.prepare("INSERT INTO audit_log (actor, action, entity_id) SELECT ?, 'publication_prepared', id FROM content_versions WHERE id = ? AND status = 'reviewed'").bind(subject, id),
    db.prepare("UPDATE content_versions SET status = 'published', public_key = ? WHERE id = ? AND status = 'reviewed'").bind(key, id),
  ])

  const pointer = await publication.get(pointerKey)
  const value = await pointer?.json() as { current?: string } | undefined
  if (value?.current === id) return reply(200, { id })
  const updated = await publication.put(pointerKey, JSON.stringify({ current: id, previous: value?.current }), {
    onlyIf: pointer ? { etagMatches: pointer.etag } : { etagDoesNotMatch: '*' },
  })
  if (!updated) return reply(409, { error: 'Pointer changed concurrently; refresh and retry' })
  await audit(command === 'restore' ? 'restored' : 'activated', id).run()
  return reply(200, { id })
}
