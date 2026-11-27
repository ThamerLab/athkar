import type { PublicationBucket } from './publication.ts'
import { checkedDestination, type EntryPath } from './routes.ts'

export async function configuredDestination(bucket: PublicationBucket, path: EntryPath, origin: string, approvedOrigins: string[]) {
  for (const key of ['links/current.json', 'links/previous.json']) {
    try {
      const value = await (await bucket.get(key))?.json()
      if (typeof value !== 'object' || value === null || Array.isArray(value)) continue
      const map = value as { routes?: Record<string, unknown>; previous?: Record<string, unknown> }
      for (const candidate of [map.routes?.[path], map.previous?.[path], (value as Record<string, unknown>)[path]]) {
        if (checkedDestination(candidate, origin, approvedOrigins)) return candidate as string
      }
    } catch { /* Try the previous version, then the reserved path default. */ }
  }
}
