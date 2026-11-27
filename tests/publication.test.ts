import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emptyCatalog } from '../src/catalog.ts'
import { publishedCatalog } from '../worker/publication.ts'

test('public catalog falls back to the previous validated release without D1', async () => {
  const previous = { ...emptyCatalog, version: 'release-1' }
  const objects = new Map<string, unknown>([
    ['catalog/current.json', { current: 'release-2', previous: 'release-1' }],
    ['catalog/versions/release-2.json', { version: 'release-2', recordings: [] }],
    ['catalog/versions/release-1.json', previous],
  ])
  const bucket = { async get(key: string) { return objects.has(key) ? { async json() { return objects.get(key) } } : null } }
  const response = await publishedCatalog(bucket)
  assert.deepEqual(await response?.json(), previous)
  assert.equal(await publishedCatalog({ async get() { throw new Error('unavailable') } }), undefined)
})
