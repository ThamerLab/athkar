import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { entryRedirect, workerPaths } from '../worker/routes.ts'

test('all published entry routes redirect with HTTPS and no-store, including trailing slashes', () => {
  const expected = ['/n/c', '/n/s', '/n', '/q/c', '/q/s', '/q', '/nfc']
  assert.deepEqual(workerPaths, [...expected, ...expected.map(path => path + '/')])
  const deployment = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'))
  assert.deepEqual(deployment.assets.run_worker_first, [...workerPaths, '/catalog.json', '/admin', '/admin/*', '/api/admin', '/api/admin/*'])
  for (const path of workerPaths) {
    const response = entryRedirect(new Request('http://example.test' + path + '?next=https://example.net'))
    assert.equal(response?.status, 302)
    assert.equal(response?.headers.get('Location'), 'https://example.test/play')
    assert.equal(response?.headers.get('Cache-Control'), 'no-store')
  }
  assert.equal(entryRedirect(new Request('https://example.test/play')), undefined)
  assert.equal(entryRedirect(new Request('https://example.test/n', { method: 'POST' }))?.status, 405)
})

test('modifiable destinations reject unapproved origins, administrative routes and redirect loops', () => {
  const request = new Request('https://example.test/q')
  const redirect = (destination: string, origins: string[] = []) => entryRedirect(request, destination, origins)?.headers.get('Location')
  for (const input of ['//evil.test', 'javascript:alert(1)', '/admin/releases', '/%2561dmin', '/%6e/c', '/checkout', '/%2foutside', '/play?token=secret']) {
    assert.equal(redirect(input), 'https://example.test/play', input)
  }
  assert.equal(redirect('/adhkar/travel'), 'https://example.test/adhkar/travel')
  assert.equal(redirect('https://approved.test/guide'), 'https://example.test/play')
  assert.equal(redirect('https://approved.test/guide', ['https://approved.test']), 'https://approved.test/guide')
})
