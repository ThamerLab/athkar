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
