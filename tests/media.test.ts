import { test } from 'node:test'
import assert from 'node:assert/strict'
import { promoteMedia, stageMedia, type MediaBucket } from '../worker/media.ts'
import type { Recording } from '../src/catalog.ts'

function bucket() {
  const objects = new Map<string, { data: ArrayBuffer; contentType: string }>()
  const binding: MediaBucket = {
    async get(key) {
      const found = objects.get(key)
      return found ? { body: new Response(found.data).body!, size: found.data.byteLength, httpMetadata: { contentType: found.contentType } } : null
    },
    async put(key, body, { httpMetadata }) {
      if (objects.has(key)) return null
      objects.set(key, { data: await new Response(body).arrayBuffer(), contentType: httpMetadata.contentType })
      return {}
    },
  }
  return { binding, objects }
}

test('recordings require valid private staging and a rights reference before public promotion', async () => {
  const staged = bucket()
  const audio = bucket()
  const upload = (body: string) => stageMedia(new Request('https://app.example.test/api/admin/media', {
    method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body,
  }), staged.binding)
  assert.equal(await upload('bogus-content'), undefined)
  const file = await upload('RIFF0000WAVE-synthetic-fixture')
  assert.ok(file)
  assert.equal(audio.objects.size, 0)
  const origin = 'https://audio.example.test'
  const item: Recording = { url: origin + '/' + file.key, bytes: file.bytes, id: 'test', reciter: 'test',
    license: 'test', version: '1', duration: 1, category: 'travel' }
  assert.equal(await promoteMedia([item], origin, staged.binding, audio.binding), false)
  assert.equal(await promoteMedia([{ ...item, bytes: 1, rightsReference: 'test' }], origin, staged.binding, audio.binding), false)
  assert.equal(await promoteMedia([{ ...item, rightsReference: 'test' }], origin, staged.binding, audio.binding), true)
  assert.equal(audio.objects.size, 1)
})
