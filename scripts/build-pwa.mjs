import { createHash } from 'node:crypto'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { identity } from '../src/identity-data.ts'
import { workerPaths } from '../worker/routes.ts'

const assets = (await readdir('dist/assets')).sort().map(name => '/assets/' + name)
const manifest = {
  id: '/', start_url: '/', scope: '/', lang: 'ar', dir: 'rtl',
  name: identity.arabic, short_name: identity.arabic,
  display: 'standalone', theme_color: identity.colors.forest, background_color: identity.colors.ivory,
  icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
}
const html = await readFile('dist/index.html', 'utf8')
const catalog = await readFile('dist/catalog.json', 'utf8')
const icon = await readFile('dist/icon.svg', 'utf8')
const source = await readFile('scripts/sw.js', 'utf8')
const version = createHash('sha256').update(JSON.stringify([assets, manifest, html, catalog, icon, source, workerPaths])).digest('hex').slice(0, 20)
await writeFile('dist/manifest.webmanifest', JSON.stringify(manifest))
await writeFile('dist/sw.js', [
  'const cacheName = ' + JSON.stringify('listener-shell-' + version),
  'const bypass = new Set(' + JSON.stringify(workerPaths) + ')',
  'const precache = ' + JSON.stringify(['/index.html', '/manifest.webmanifest', '/icon.svg', '/catalog.json', ...assets]),
  source,
].join('\n'))
