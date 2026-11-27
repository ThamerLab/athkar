import { useState } from 'react'
import { categories, emptyCatalog, type Catalog, type Category } from './catalog'
import { defaultSite, editablePages, type EditablePage, type Product } from './site'

export default function AdminEditor({ onSave, pending, source }: { onSave: (draft: string) => void; pending: boolean; source?: Catalog }) {
  const [draft, setDraft] = useState<Catalog>({ ...emptyCatalog, ...defaultSite, ...source, version: '' })
  const [category, setCategory] = useState<Category>('morning')
  const [notice, setNotice] = useState('')
  const identity = draft.identity ?? defaultSite.identity
  const products = draft.products ?? defaultSite.products
  const updateEntry = (index: number, changes: Partial<Catalog['entries'][Category][number]>) => {
    setDraft(current => ({ ...current, entries: { ...current.entries,
      [category]: current.entries[category].map((entry, key) => key === index ? { ...entry, ...changes } : entry),
    } }))
  }
  const upload = async (file: File) => {
    const response = await fetch('/api/admin/media', { method: 'POST', body: file,
      headers: { 'Content-Type': file.type, 'X-Admin-Request': '1' },
    })
    if (!response.ok) throw new Error()
    const { url, bytes } = await response.json()
    const duration = await new Promise<number>((resolve, reject) => {
      const local = URL.createObjectURL(file)
      const audio = new Audio()
      const finish = () => URL.revokeObjectURL(local)
      audio.onloadedmetadata = () => { finish(); resolve(audio.duration) }
      audio.onerror = () => { finish(); reject(new Error()) }
      audio.src = local
    })
    setDraft(current => ({ ...current, recordings: [...current.recordings, {
      id: crypto.randomUUID(), category, reciter: '', url, bytes, duration, license: '', rightsReference: '', version: '1',
    }] }))
  }
  return <form className="admin-editor" onSubmit={event => { event.preventDefault(); onSave(JSON.stringify(draft)) }}>
    <label>معرّف الإصدار<input required pattern="[a-zA-Z0-9_-]{1,80}" value={draft.version} onChange={e => setDraft({ ...draft, version: e.target.value })} /></label>
    <details open><summary>الهوية</summary><div className="admin-fields">
      {([['arabic', 'الاسم العربي'], ['english', 'الاسم الإنجليزي'], ['tagline', 'الشعار اللفظي'], ['description', 'التعريف']] as const).map(([key, label]) =>
        <label key={key}>{label}<input required value={identity[key]} onChange={e => setDraft({ ...draft, identity: { ...identity, [key]: e.target.value } })} /></label>)}
      <div className="controls">{Object.entries(identity.colors).map(([key, color]) => <label key={key}>
        {{ forest: 'اللون الأساسي', ivory: 'الخلفية', gold: 'اللون الذهبي' }[key]}
        <input type="color" value={color} onChange={e => setDraft({ ...draft, identity: { ...identity, colors: { ...identity.colors, [key]: e.target.value } } })} />
      </label>)}</div>
    </div></details>
    <details><summary>الصفحات والتوقيت</summary><div className="admin-fields">
      {Object.entries(editablePages).map(([key, label]) => <label key={key}>{label}<textarea maxLength={4000}
        value={draft.pages?.[key as EditablePage] ?? ''} onChange={e => setDraft({ ...draft, pages: { ...draft.pages, [key]: e.target.value } })} /></label>)}
      <label>بداية الصباح<input type="time" value={draft.schedule?.start ?? '04:00'} onChange={e => setDraft({ ...draft, schedule: {
        start: e.target.value, end: draft.schedule?.end ?? '16:00',
      } })} /></label>
      <label>بداية المساء<input type="time" value={draft.schedule?.end ?? '16:00'} onChange={e => setDraft({ ...draft, schedule: {
        start: draft.schedule?.start ?? '04:00', end: e.target.value,
      } })} /></label>
    </div></details>
    <details><summary>النصوص والتسجيلات</summary><div className="admin-fields">
      <label>التصنيف<select value={category} onChange={e => setCategory(e.target.value as Category)}>
        {Object.entries(categories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      {draft.entries[category].map((entry, index) => <fieldset key={entry.id}>
        <label>النص<textarea required value={entry.text} onChange={e => updateEntry(index, { text: e.target.value })} /></label>
        <label>المصدر<input required value={entry.source} onChange={e => updateEntry(index, { source: e.target.value })} /></label>
        <label>التكرارات<input type="number" min="1" required value={entry.repetitions} onChange={e => updateEntry(index, { repetitions: e.target.valueAsNumber })} /></label>
        <button type="button" onClick={() => setDraft({ ...draft, entries: { ...draft.entries, [category]: draft.entries[category].filter(item => item.id !== entry.id) } })}>إزالة النص</button>
      </fieldset>)}
      <button type="button" onClick={() => setDraft({ ...draft, entries: { ...draft.entries, [category]: [...draft.entries[category], { id: crypto.randomUUID(), text: '', source: '', repetitions: 1 }] } })}>أضف نصًا</button>
      <label>ملف تسجيل للمراجعة<input type="file" accept="audio/mpeg,audio/wav,audio/ogg" onChange={e => {
        const file = e.target.files?.[0]
        if (!file) return
        setNotice('جارٍ رفع التسجيل للمراجعة…')
        void upload(file).then(() => setNotice('تم رفع الملف إلى المخزن الخاص.')).catch(() => setNotice('تعذّر رفع التسجيل.'))
      }} /></label>
      <p role="status">{notice}</p>
      {draft.recordings.map(recording => <fieldset key={recording.id}>
        <legend>{categories[recording.category]}</legend>
        {([['reciter', 'القارئ'], ['license', 'الترخيص'], ['rightsReference', 'مرجع الإذن بإعادة النشر والتنزيل']] as const).map(([key, label]) =>
          <label key={key}>{label}<input required value={recording[key] ?? ''} onChange={e => setDraft({ ...draft,
            recordings: draft.recordings.map(item => item.id === recording.id ? { ...item, [key]: e.target.value } : item),
          })} /></label>)}
          <button type="button" onClick={() => setDraft({ ...draft, recordings: draft.recordings.filter(item => item.id !== recording.id) })}>إزالة التسجيل</button>
      </fieldset>)}
    </div></details>
    <details><summary>كتالوج «قريبًا»</summary><div className="admin-fields">
      <ProductFields products={products} onChange={products => setDraft({ ...draft, products })} />
    </div></details>
    <button className="primary" disabled={pending}>حفظ مسودة الإصدار</button>
  </form>
}

export function ProductFields({ products, onChange }: { products: Product[]; onChange: (products: Product[]) => void }) {
  return <>
      {products.map((product, index) => <fieldset key={index}>
        {([['slug', 'مسار المنتج'], ['name', 'الاسم'], ['description', 'الوصف'], ['specifications', 'المواصفات']] as const).map(([key, label]) =>
          <label key={key}>{label}<input value={product[key]} required={key === 'slug' || key === 'name'} onChange={e => onChange(products.map((item, position) => index === position ? { ...item, [key]: e.target.value } : item))} /></label>)}
        <label><input type="checkbox" checked={product.visible} onChange={e => onChange(products.map((item, position) => index === position ? { ...item, visible: e.target.checked } : item))} /> ظاهر في الكتالوج</label>
        <button type="button" onClick={() => onChange(products.filter((_, position) => index !== position))}>إزالة المنتج</button>
      </fieldset>)}
      <button type="button" onClick={() => onChange([...products, { slug: '', name: '', description: '', specifications: '', visible: false }])}>أضف منتجًا</button>
  </>
}
