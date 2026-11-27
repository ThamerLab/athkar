import { validateCatalog } from '../src/catalog.ts'

export interface PublicationBucket {
  get(key: string): Promise<{ json(): Promise<unknown> } | null>
}

const versionPattern = /^[A-Za-z0-9_-]{1,80}$/

async function readVersion(bucket: PublicationBucket, version: unknown) {
  if (typeof version !== 'string' || !versionPattern.test(version)) return
  try {
    const object = await bucket.get('catalog/versions/' + version + '.json')
    const catalog = await object?.json()
    if (validateCatalog(catalog) && catalog.version === version) return catalog
  } catch { /* The previous version or shipped asset remains available. */ }
}

export async function publishedCatalog(bucket: PublicationBucket) {
  try {
    const pointer = await bucket.get('catalog/current.json')
    const value = await pointer?.json()
    if (typeof value === 'object' && value !== null) {
      const { current, previous } = value as { current?: unknown; previous?: unknown }
      const catalog = await readVersion(bucket, current) ?? await readVersion(bucket, previous)
      if (catalog) return Response.json(catalog, { headers: { 'Cache-Control': 'public, max-age=30' } })
    }
  } catch { /* Use the shipped snapshot when the bucket cannot be read. */ }
}
