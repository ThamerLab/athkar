import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'

const publicLaunch = process.argv[2] === '--public'
if (process.argv.length > (publicLaunch ? 3 : 2)) throw new Error('Unsupported launch option.')

const host = 'athkar.t4mer.com'
const origin = 'https://' + host
const { CLOUDFLARE_ACCOUNT_ID: accountId, ATHKAR_ACCESS_ISSUER: issuer, ATHKAR_ACCESS_AUDIENCE: audience } = process.env
if (!/^[a-f0-9]{32}$/i.test(accountId ?? '')) throw new Error('Set CLOUDFLARE_ACCOUNT_ID.')
const validAccess = /^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer ?? '') &&
  /^[a-f0-9]{64}$/i.test(audience ?? '')
if ((!publicLaunch || issuer || audience) && !validAccess) {
  throw new Error('Set the verified Access issuer and application audience.')
}

const base = JSON.parse(await readFile(new URL('../wrangler.jsonc', import.meta.url), 'utf8'))
const config = {
  name: publicLaunch ? 'athkar-public' : 'athkar-private-preview',
  account_id: accountId,
  compatibility_date: base.compatibility_date,
  main: resolve(base.main),
  workers_dev: false,
  preview_urls: false,
  routes: [{ pattern: host, custom_domain: true }],
  assets: { ...base.assets, directory: resolve(base.assets.directory), run_worker_first: publicLaunch ? base.assets.run_worker_first : true },
  vars: {
    ADMIN_ORIGIN: origin,
    ...(validAccess ? { ACCESS_ISSUER: issuer, ACCESS_AUDIENCE: audience } : {}),
    ...(publicLaunch ? {} : { PRIVATE_PREVIEW: '1', PREVIEW_AUDIENCE: audience }),
  },
}
await mkdir('.wrangler', { recursive: true })
await writeFile(publicLaunch ? '.wrangler/public-launch.json' : '.wrangler/private-preview.json', JSON.stringify(config, null, 2) + '\n', { mode: 0o600 })
