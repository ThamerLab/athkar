import { test } from 'node:test'
import assert from 'node:assert/strict'
import { suggested, emptyCatalog, validateCatalog, minutes } from '../src/catalog.ts'
const at = (hour: number, minute: number) => new Date(2026, 10, 27, hour, minute)
test('local morning boundaries are inclusive at start and exclusive at end', () => {
  assert.equal(suggested(at(3, 59)), 'evening')
  assert.equal(suggested(at(4, 0)), 'morning')
  assert.equal(suggested(at(15, 59)), 'morning')
  assert.equal(suggested(at(16, 0)), 'evening')
})
test('custom windows can cross midnight', () => {
  assert.equal(suggested(at(23, 0), '22:00', '05:00'), 'morning')
  assert.equal(suggested(at(4, 59), '22:00', '05:00'), 'morning')
  assert.equal(suggested(at(5, 0), '22:00', '05:00'), 'evening')
  assert.equal(minutes('24:00'), null)
})
test('catalog rejects missing fields, invalid repetitions and unsafe audio links', () => {
  assert.equal(validateCatalog(emptyCatalog), true)
  assert.equal(validateCatalog({ version: '1', entries: {}, recordings: [] }), false)
  assert.equal(validateCatalog({ ...emptyCatalog, entries: { ...emptyCatalog.entries, morning: [
    { id: 'x', text: 'fixture', source: 'fixture', repetitions: -1 },
  ] } }), false)
  const recording = { id: 'sample', category: 'travel', reciter: 'fixture', duration: 30, bytes: 10, version: '1', license: 'fixture' }
  assert.equal(validateCatalog({ ...emptyCatalog, recordings: [{ ...recording, url: 'javascript:alert(1)' }] }), false)
  assert.equal(validateCatalog({ ...emptyCatalog, recordings: [{ ...recording, url: 'https://example.com/sample.wav' }] }), true)
})
