import { validIdentity, validPages, validProducts, validSchedule, type Product, type SiteIdentity, type SitePages, type SiteSchedule } from './site.ts'

export const categories = {
  morning: 'أذكار الصباح',
  evening: 'أذكار المساء',
  travel: 'دعاء السفر',
} as const

export type Category = keyof typeof categories
export type Recording = {
  id: string
  category: Category
  reciter: string
  url: string
  duration: number
  bytes: number
  version: string
  license: string
  rightsReference?: string
}
export type Entry = { id: string; text: string; source: string; repetitions: number }
export type Catalog = { version: string; entries: Record<Category, Entry[]>; recordings: Recording[]; identity?: SiteIdentity; products?: Product[]; pages?: SitePages; schedule?: SiteSchedule }
export const emptyCatalog: Catalog = {
  version: 'development', entries: { morning: [], evening: [], travel: [] }, recordings: [],
}

export function minutes(value: string): number | null {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return null
  const [hour, minute] = value.split(':').map(Number)
  return hour * 60 + minute
}

export function suggested(now: Date, start = '04:00', end = '16:00'): 'morning' | 'evening' {
  const from = minutes(start) ?? 240
  const until = minutes(end) ?? 960
  const current = now.getHours() * 60 + now.getMinutes()
  const morning = from < until ? from <= current && current < until : current >= from || current < until
  return morning ? 'morning' : 'evening'
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasOnlyFields(value: Record<string, unknown>, fields: readonly string[]): boolean {
  return Object.keys(value).every(key => fields.includes(key))
}

function hasText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

export function validateCatalog(value: unknown): value is Catalog {
  if (!record(value) || !hasOnlyFields(value, ['version', 'entries', 'recordings', 'identity', 'products', 'pages', 'schedule']) ||
      !hasText(value.version) || !record(value.entries) || !Array.isArray(value.recordings)) return false
  if (value.identity !== undefined && !validIdentity(value.identity)) return false
  if (value.products !== undefined && !validProducts(value.products)) return false
  if (value.pages !== undefined && !validPages(value.pages)) return false
  if (value.schedule !== undefined && !validSchedule(value.schedule)) return false
  if (!hasOnlyFields(value.entries, Object.keys(categories))) return false
  const entries = value.entries
  const validEntries = Object.keys(categories).every(category => {
    const entriesInCategory = entries[category]
    return Array.isArray(entriesInCategory) && entriesInCategory.every(item =>
      record(item) && hasOnlyFields(item, ['id', 'text', 'source', 'repetitions']) && hasText(item.id) && hasText(item.text) && hasText(item.source) &&
      positive(item.repetitions) && Number.isInteger(item.repetitions))
  })
  const ids = new Set<string>()
  return validEntries && value.recordings.every(item => {
    if (!record(item) || !hasOnlyFields(item, ['id', 'category', 'reciter', 'url', 'duration', 'bytes', 'version', 'license', 'rightsReference']) ||
      !hasText(item.id) || ids.has(item.id) ||
      !hasText(item.category) || !Object.hasOwn(categories, item.category) ||
      !hasText(item.reciter) || !hasText(item.url) || !hasText(item.version) ||
      !hasText(item.license) ||
      (item.rightsReference !== undefined && (!hasText(item.rightsReference) || item.rightsReference.length > 500)) || !positive(item.duration) || !positive(item.bytes) ||
      !Number.isInteger(item.bytes)) return false
    try {
      const url = new URL(item.url)
      if (url.protocol !== 'https:' || url.username || url.password) return false
      ids.add(item.id)
      return true
    } catch { return false }
  })
}
