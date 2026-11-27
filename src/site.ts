import { identity } from './identity-data.ts'

export type SiteIdentity = {
  arabic: string; english: string; tagline: string; description: string
  colors: { forest: string; ivory: string; gold: string }
}
export type Product = { slug: string; name: string; description: string; specifications: string; visible: boolean }
export const defaultProducts: Product[] = [
  { slug: 'hanger', name: 'تعليقة السيارة', description: 'تعليقة NFC للاستخدام في السيارة.', specifications: '', visible: true },
  { slug: 'sticker', name: 'ملصق NFC', description: 'ملصق NFC للأسطح المناسبة.', specifications: '', visible: true },
]
export const defaultSite = { identity, products: defaultProducts }

export function exact(value: unknown, keys: string[]): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key))
}

function text(value: unknown, limit: number, allowEmpty = false): value is string {
  return typeof value === 'string' && value.length <= limit && (allowEmpty || value.trim().length > 0)
}

export function validIdentity(value: unknown): value is SiteIdentity {
  return exact(value, ['arabic', 'english', 'tagline', 'description', 'colors']) &&
    text(value.arabic, 60) && text(value.english, 60) && text(value.tagline, 120) && text(value.description, 250) &&
    exact(value.colors, ['forest', 'ivory', 'gold']) &&
    Object.values(value.colors).every(color => typeof color === 'string' && /^#[a-f0-9]{6}$/i.test(color))
}

export function validProducts(value: unknown): value is Product[] {
  if (!Array.isArray(value) || value.length > 100) return false
  const slugs = new Set<string>()
  return value.every(item => {
    if (!exact(item, ['slug', 'name', 'description', 'specifications', 'visible']) ||
        typeof item.slug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.slug) ||
        item.slug.length > 64 || slugs.has(item.slug) || !text(item.name, 90) ||
        !text(item.description, 500, true) || !text(item.specifications, 1000, true) ||
        typeof item.visible !== 'boolean') return false
    slugs.add(item.slug)
    return true
  })
}

export const editablePages = { about: 'عن المشروع', guide: 'طريقة الاستخدام', self: 'الصناعة الذاتية', faq: 'الأسئلة الشائعة', contribute: 'المساهمة' }
export type EditablePage = keyof typeof editablePages
export type SitePages = Partial<Record<EditablePage, string>>
export function validPages(value: unknown): value is SitePages {
  return typeof value === 'object' && value !== null && !Array.isArray(value) &&
    Object.entries(value).every(([key, body]) => Object.hasOwn(editablePages, key) && text(body, 4000, true))
}
export type SiteSchedule = { start: string; end: string }
export function validSchedule(value: unknown): value is SiteSchedule {
  if (!exact(value, ['start', 'end']) || value.start === value.end) return false
  return [value.start, value.end].every(time => typeof time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))
}
