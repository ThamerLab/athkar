import { test } from 'node:test'
import assert from 'node:assert/strict'
import worker from '../worker/index.ts'

test('private preview denies unauthenticated navigation and direct static assets', async () => {
  const env = { PRIVATE_PREVIEW: '1', ASSETS: { async fetch() { throw new Error('Private asset should remain private') } } }
  for (const path of ['/', '/play', '/catalog.json', '/assets/app.js', '/api/admin/releases']) {
    const result = await worker.fetch(new Request('https://example.test' + path), env)
    assert.equal(result.status, 401)
    assert.equal(result.headers.get('Cache-Control'), 'private, no-store')
  }
})

test('preview requires a signed token for its own audience and disables offline shell caching', async t => {
  const { exportJWK, generateKeyPair, SignJWT } = await import('jose')
  const issuer = 'https://preview-test.cloudflareaccess.com'
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  t.mock.method(globalThis, 'fetch', async (url: URL) => {
    assert.equal(String(url), issuer + '/cdn-cgi/access/certs')
    return Response.json({ keys: [{ ...await exportJWK(publicKey), kid: 'preview', alg: 'RS256' }] })
  })
  const env = {
    PRIVATE_PREVIEW: '1', ACCESS_ISSUER: issuer, PREVIEW_AUDIENCE: 'preview-aud',
    ASSETS: { async fetch() { return new Response('fixture') } },
  }
  const auth = async (path: string, audience: string) => {
    const jwt = await new SignJWT({}).setProtectedHeader({ alg: 'RS256', kid: 'preview' })
      .setIssuer(issuer).setAudience(audience).setSubject('tester').setExpirationTime('5m').sign(privateKey)
    return worker.fetch(new Request('https://athkar.t4mer.com' + path, {
      headers: { 'Cf-Access-Jwt-Assertion': jwt },
    }), env)
  }
  assert.equal((await auth('/', 'other')).status, 401)
  const asset = await auth('/assets/app.js', 'preview-aud')
  assert.equal(await asset.text(), 'fixture')
  assert.equal(asset.headers.get('Cache-Control'), 'private, no-store')
  assert.equal(asset.headers.get('X-Robots-Tag'), 'noindex, nofollow')
  assert.equal((await auth('/sw.js', 'preview-aud')).status, 404)
})

test('public mode serves pages without login and keeps unconfigured administration closed', async () => {
  const env = { ASSETS: { async fetch() { return new Response('public page') } } }
  assert.equal(await (await worker.fetch(new Request('https://athkar.t4mer.com/'), env)).text(), 'public page')
  for (const path of ['/admin', '/api/admin/releases']) {
    const result = await worker.fetch(new Request('https://athkar.t4mer.com' + path), env)
    assert.equal(result.status, 503)
    assert.equal(result.headers.get('Cache-Control'), 'no-store')
  }
})
