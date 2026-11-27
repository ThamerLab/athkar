import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { entryPaths } from '../worker/routes.ts'

test('the initial migration seeds only categories and route metadata and protects the route contract', () => {
  using db = new DatabaseSync(':memory:')
  db.exec(readFileSync(new URL('../migrations/0001_initial.sql', import.meta.url), 'utf8'))
  const paths = db.prepare('SELECT path FROM link_routes ORDER BY path').all().map(row => row.path)
  assert.deepEqual(paths, [...entryPaths, '/play'].sort())
  assert.throws(() => db.exec("DELETE FROM link_routes WHERE path = '/n'"), /permanent/)
  assert.throws(() => db.exec("UPDATE link_routes SET path = '/new' WHERE path = '/q'"), /permanent/)
  assert.equal(db.prepare('SELECT count(*) AS count FROM recordings').get()?.count, 0)
  assert.equal(db.prepare('SELECT count(*) AS count FROM adhkar').get()?.count, 0)
})
