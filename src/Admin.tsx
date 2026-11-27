import { useEffect, useState } from 'react'

import AdminEditor, { ProductFields } from './AdminEditor'
import type { Product } from './site'
import AdminLinks from './AdminLinks'
import { validateCatalog } from './catalog'

type Release = { id: string; status: string }

async function api(path = '', method = 'GET', body?: string) {
  const response = await fetch('/api/admin/releases' + path, {
    method, body,
    headers: method === 'POST' ? { 'Content-Type': 'application/json', 'X-Admin-Request': '1' } : undefined,
  })
  if (!response.ok) throw new Error(String(response.status))
  return response.json()
}

export default function Admin() {
  const [store, setStore] = useState<{ base: string; products: Product[] }>()
  const [releases, setReleases] = useState<Release[]>()
  const [preview, setPreview] = useState<unknown>()
  const [editor, setEditor] = useState<{ revision: number; source?: import('./catalog').Catalog }>({ revision: 0 })
  const [status, setStatus] = useState('')
  const [pending, setPending] = useState(false)
  useEffect(() => {
    void api().then(data => setReleases(data.releases)).catch(async () => {
      try {
        const response = await fetch('/api/admin/products')
        if (!response.ok) throw new Error()
        setStore(await response.json())
      } catch { setStatus('تعذّر الوصول إلى الإدارة.') }
    })
  }, [])
  const run = async (path: string, method: string, body?: string) => {
    setPending(true)
    setStatus('')
    try {
      const result = await api(path, method, body)
      if (method === 'GET') setPreview(result)
      else {
        setReleases((await api()).releases)
        setStatus('تم حفظ الإجراء.')
      }
    } catch (error) {
      setStatus(error instanceof Error ? 'تعذّر إكمال الإجراء (' + error.message + ').' : 'تعذّر إكمال الإجراء.')
    } finally { setPending(false) }
  }
  return <section className="page">
    <h1>إدارة إصدارات المحتوى</h1>
    {store && <form className="admin-fields" onSubmit={event => {
      event.preventDefault()
      setPending(true)
      void fetch('/api/admin/products', { method: 'POST', body: JSON.stringify(store),
        headers: { 'Content-Type': 'application/json', 'X-Admin-Request': '1' },
      }).then(response => setStatus(response.ok ? 'حُفظ الكتالوج للمراجعة.' : 'تعذّر حفظ الكتالوج.'))
        .catch(() => setStatus('تعذّر حفظ الكتالوج.')).finally(() => setPending(false))
    }}>
      <h2>كتالوج «قريبًا»</h2>
      <ProductFields products={store.products} onChange={products => setStore({ ...store, products })} />
      <button disabled={pending}>حفظ الكتالوج للمراجعة</button>
    </form>}
    {releases && <>
      <AdminEditor key={editor.revision} source={editor.source} pending={pending} onSave={draft => void run('', 'POST', draft)} />
      <AdminLinks />
      <h2>إصدارات المحتوى</h2>
      <ul>{releases.map(release => <li className="controls" key={release.id}>
        <code>{release.id}</code>
        <span>{{ draft: 'مسودة', reviewed: 'مراجَع', published: 'إصدار منشور', retired: 'مؤرشف' }[release.status] ?? release.status}</span>
        <button disabled={pending} onClick={() => void run('/' + release.id, 'GET')}>معاينة</button>
        {release.status === 'draft' && <button disabled={pending} onClick={() => void run('/' + release.id + '/review', 'POST')}>اعتماد المراجعة</button>}
        {release.status === 'reviewed' && <button disabled={pending} onClick={() => {
          if (window.confirm('تفعيل هذا الإصدار للعامة؟')) void run('/' + release.id + '/publish', 'POST')
        }}>نشر</button>}
        {release.status === 'published' && <button disabled={pending} onClick={() => {
          if (window.confirm('استعادة هذا الإصدار للعامة؟')) void run('/' + release.id + '/restore', 'POST')
        }}>استعادة</button>}
      </li>)}</ul>
      {validateCatalog(preview) && <section>
        <h2>معاينة {preview.version}</h2>
        <button onClick={() => setEditor({ revision: editor.revision + 1, source: preview })}>نسخ إلى مسودة جديدة</button>
        <pre dir="ltr" tabIndex={0}>{JSON.stringify(preview, null, 2)}</pre>
      </section>}
    </>}
    <p role="status">{status}</p>
  </section>
}
