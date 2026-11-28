import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'

const host = 'athkar.t4mer.com'
const origin = 'https://' + host
const { CLOUDFLARE_ACCOUNT_ID: accountId, ATHKAR_ACCESS_ISSUER: issuer, ATHKAR_ACCESS_AUDIENCE: audience } = process.env
if (!/^[a-f0-9]{32}$/i.test(accountId ?? '') ||
    !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer ?? '') ||
    !/^[a-f0-9]{64}$/i.test(audience ?? '')) {
  throw new Error('Set the Cloudflare account ID and the verified Access issuer and application audience.')
}

const base = JSON.parse(await readFile(new URL('../wrangler.jsonc', import.meta.url), 'utf8'))
const config = {
  name: 'athkar-private-preview',
  account_id: accountId,
  compatibility_date: base.compatibility_date,
  main: resolve(base.main),
  workers_dev: false,
  preview_urls: false,
  routes: [{ pattern: host, custom_domain: true }],
  assets: { ...base.assets, directory: resolve(base.assets.directory), run_worker_first: true },
  vars: {
    PRIVATE_PREVIEW: '1', ACCESS_ISSUER: issuer, PREVIEW_AUDIENCE: audience,
    ACCESS_AUDIENCE: audience, ADMIN_ORIGIN: origin,
  },
}
await mkdir('.wrangler', { recursive: true })
await writeFile('.wrangler/private-preview.json', JSON.stringify(config, null, 2) + '\n', { mode: 0o600 })
