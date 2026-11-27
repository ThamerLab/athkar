import assert from 'node:assert/strict'
import { test } from 'node:test'
import { admin, type AdminEnv } from '../worker/admin.ts'

test('admin denies access when configuration or authentication is absent', async () => {
  const request = new Request('https://example.test/api/admin/releases')
  const assets = { async fetch() { throw new Error('Admin must not fall through to static assets') } }
  const unavailable = await admin(request, { ASSETS: assets })
  assert.equal(unavailable.status, 503)
  const unreachable = new Proxy({}, { get() { throw new Error('Unauthenticated requests should not reach storage') } })
  const configured = {
    ASSETS: assets, DB: unreachable, DRAFTS: unreachable, PUBLICATION: unreachable,
    ACCESS_ISSUER: 'https://access.example.test', ACCESS_AUDIENCE: 'testing', ADMIN_ORIGIN: 'https://example.test',
  } as AdminEnv
  const denied = await admin(request, configured)
  assert.equal(denied.status, 401)
  assert.equal(denied.headers.get('Cache-Control'), 'no-store')
})

test('signed users draft, independently review, publish and restore versioned content', async t => {
  const { DatabaseSync } = await import('node:sqlite')
  const { readFileSync } = await import('node:fs')
  const { exportJWK, generateKeyPair, SignJWT } = await import('jose')
  const { publishedCatalog } = await import('../worker/publication.ts')
  const { emptyCatalog } = await import('../src/catalog.ts')
  const issuer = 'https://team.example.test'
  const audience = 'integration'
  const origin = 'https://app.example.test'
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const jwk = { ...await exportJWK(publicKey), kid: 'integration-key', alg: 'RS256' }
  t.mock.method(globalThis, 'fetch', async (input: string | URL) => {
    assert.equal(String(input), issuer + '/cdn-cgi/access/certs')
    return Response.json({ keys: [jwk] })
  })
  using db = new DatabaseSync(':memory:')
  db.exec(readFileSync(new URL('../migrations/0001_initial.sql', import.meta.url), 'utf8'))
  db.exec("INSERT INTO roles VALUES ('editor', 'editor'), ('reviewer', 'reviewer'), ('owner', 'owner'), ('store', 'store_manager')")
  const prepare = (sql: string) => {
    const statement = db.prepare(sql)
    let values: string[] = []
    return {
      bind(...args: string[]) { values = args; return this },
      async first() { return statement.get(...values) ?? null },
      async all() { return { results: statement.all(...values) } },
      async run() { const result = statement.run(...values); return { meta: result } },
    }
  }
  function bucket() {
    const data = new Map<string, { etag: string; text: string }>()
    let serial = 0
    return {
      async get(key: string) {
        const value = data.get(key)
        return value ? { etag: value.etag, async json() { return JSON.parse(value.text) } } : null
      },
      async put(key: string, text: string, options?: { onlyIf?: { etagMatches?: string; etagDoesNotMatch?: string } }) {
        const value = data.get(key)
        if (options?.onlyIf?.etagDoesNotMatch === '*' && value) return null
        if (options?.onlyIf?.etagMatches && value?.etag !== options.onlyIf.etagMatches) return null
        const etag = String(++serial)
        data.set(key, { etag, text })
        return { etag }
      },
    }
  }
  const publication = bucket()
  const env = {
    ASSETS: { async fetch() { return new Response('asset') } }, DRAFTS: bucket(), PUBLICATION: publication,
    ACCESS_ISSUER: issuer, ACCESS_AUDIENCE: audience, ADMIN_ORIGIN: origin, DISTRIBUTION_ORIGIN: origin,
    DB: { prepare, async batch(statements: ReturnType<typeof prepare>[]) {
      db.exec('BEGIN')
      try {
        for (const statement of statements) await statement.run()
        db.exec('COMMIT')
      } catch (error) { db.exec('ROLLBACK'); throw error }
    } },
  } as unknown as AdminEnv
  const request = async (sub: string, path = '', body?: object, requestOrigin = origin, resource = 'releases', recent = true) => {
    const token = await new SignJWT({}).setProtectedHeader({ alg: 'RS256', kid: 'integration-key' })
      .setIssuer(issuer).setAudience(audience).setSubject(sub).setIssuedAt(Math.floor(Date.now() / 1000) - (recent ? 0 : 600)).setExpirationTime('5m').sign(privateKey)
    return admin(new Request(origin + '/api/admin/' + resource + path, {
      method: 'POST', body: body && JSON.stringify(body),
      headers: { 'Cf-Access-Jwt-Assertion': token, Origin: requestOrigin, 'X-Admin-Request': '1', 'Content-Type': 'application/json' },
    }), env)
  }
  for (const version of ['test-1', 'test-2']) {
    const catalog = { ...emptyCatalog, version }
    assert.equal((await request('editor', '', catalog, 'https://other.example.test')).status, 403)
    assert.equal((await request('editor', '', catalog)).status, 201)
    assert.equal(await publication.get('catalog/versions/' + version + '.json'), null)
    assert.equal((await request('owner', '/' + version + '/publish')).status, 409)
    assert.equal((await request('editor', '/' + version + '/review')).status, 403)
    assert.equal((await request('reviewer', '/' + version + '/review')).status, 200)
    assert.equal((await request('reviewer', '/' + version + '/publish')).status, 403)
    assert.equal((await request('owner', '/' + version + '/publish')).status, 200)
  }
  assert.equal((await (await publishedCatalog(publication))?.json()).version, 'test-2')
  assert.equal((await request('owner', '/test-1/restore')).status, 200)
  assert.equal((await (await publishedCatalog(publication))?.json()).version, 'test-1')
  assert.equal(db.prepare("SELECT count(*) AS total FROM audit_log WHERE action = 'restored'").get()?.total, 1)
  const firstLink = { path: '/n', destination: '/adhkar/travel' }
  assert.equal((await request('editor', '', firstLink, origin, 'links')).status, 403)
  assert.equal((await request('owner', '', firstLink, origin, 'links', false)).status, 428)
  assert.equal((await request('owner', '', { ...firstLink, destination: '/admin' }, origin, 'links')).status, 400)
  assert.equal((await request('owner', '', firstLink, origin, 'links')).status, 200)
  assert.equal((await request('owner', '', { path: '/n', restore: true }, origin, 'links')).status, 200)
  assert.equal(db.prepare("SELECT destination FROM link_routes WHERE path = '/n'").get()?.destination, '/play')
  const created = await request('owner', '', { supplier: 'fixture', product: 'sticker', quantity: 5, design: 'fixture', inspection: 'fixture passed' }, origin, 'batches')
  assert.equal(created.status, 201)
  const { id } = await created.json()
  assert.equal((await request('owner', '/' + id + '/lock', {}, origin, 'batches')).status, 409)
  assert.equal((await request('owner', '/' + id + '/approve', {}, origin, 'batches')).status, 200)
  assert.equal((await request('owner', '/' + id + '/lock', {}, origin, 'batches')).status, 200)
  assert.equal((await request('store', '', { ...emptyCatalog, version: 'store-full' })).status, 403)
  const productDraft = await request('store', '', {
    base: 'test-1', products: [{ slug: 'test', name: 'test', description: 'test', specifications: '', visible: true }],
  }, origin, 'products')
  assert.equal(productDraft.status, 201)
  assert.equal((await (await publishedCatalog(publication))?.json()).version, 'test-1')
})
