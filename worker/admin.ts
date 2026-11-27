import { createRemoteJWKSet, jwtVerify } from 'jose'
import { validateCatalog } from '../src/catalog.ts'
import type { PublicationBucket } from './publication.ts'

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

async function actor(request: Request, issuer: string, audience: string) {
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
    return payload.sub ?? null
  } catch { return null }
}

async function readCatalog(request: Request) {
  const limit = 256 * 1024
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
    const result: unknown = JSON.parse(body + decoder.decode())
    return validateCatalog(result) && validId.test(result.version) ? result : null
  } catch { return null }
  finally { await reader.cancel().catch(() => {}) }
}

export async function admin(request: Request, env: AdminEnv) {
  const { DB: db, DRAFTS: drafts, PUBLICATION: publication, ACCESS_ISSUER: issuer,
    ACCESS_AUDIENCE: audience, ADMIN_ORIGIN: adminOrigin } = env
  const path = new URL(request.url).pathname
  if (!db || !drafts || !publication || !issuer || !audience || !adminOrigin) {
    return reply(503, { error: 'Administration is unavailable' })
  }
  const subject = await actor(request, issuer, audience)
  if (!subject) return reply(401, { error: 'Authentication required' })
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
  if (request.method !== 'POST' || request.headers.get('Origin') !== adminOrigin ||
      request.headers.get('X-Admin-Request') !== '1') {
    return reply(403, { error: 'Request rejected' })
  }
  const audit = (action: string, id: string) => db.prepare(
    'INSERT INTO audit_log (actor, action, entity_id) VALUES (?, ?, ?)',
  ).bind(subject, action, id)

  if (path === '/api/admin/releases') {
    if (!isEditor) return reply(403, { error: 'Editor role required' })
    const catalog = await readCatalog(request)
    if (!catalog) return reply(400, { error: 'Invalid catalog' })
    const key = 'catalog/drafts/' + catalog.version + '.json'
    const created = await drafts.put(key, JSON.stringify(catalog), { onlyIf: { etagDoesNotMatch: '*' } })
    if (!created) {
      const existing = await drafts.get(key)
      if (!existing || JSON.stringify(await existing.json()) !== JSON.stringify(catalog)) {
        return reply(409, { error: 'Version already exists' })
      }
    }
    const existingRow = await db.prepare('SELECT author FROM content_versions WHERE id = ?').bind(catalog.version).first<{ author: string }>()
    if (existingRow) return reply(existingRow.author === subject ? 200 : 409, { id: catalog.version })
    await db.batch([
      db.prepare("INSERT INTO content_versions (id, status, private_key, author) VALUES (?, 'draft', ?, ?)").bind(catalog.version, key, subject),
      audit('draft_created', catalog.version),
    ])
    return reply(201, { id: catalog.version })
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
  const serialized = JSON.stringify(catalog)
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
