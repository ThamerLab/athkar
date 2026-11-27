import { readFileSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { emptyCatalog } from '../src/catalog.ts'

test('the shipped development catalog contains no devotional content or recordings', () => {
  const catalog = JSON.parse(readFileSync(new URL('../public/catalog.json', import.meta.url), 'utf8'))
  assert.deepEqual(catalog, emptyCatalog)
  const publicFiles = readdirSync(new URL('../public/', import.meta.url), { recursive: true })
  assert.equal(publicFiles.some(name => /\.(mp3|wav|ogg|m4a|aac|flac|opus|mp4)$/i.test(String(name))), false)
})
