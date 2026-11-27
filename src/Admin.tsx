import { useEffect, useState } from 'react'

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
  const [releases, setReleases] = useState<Release[]>()
  const [draft, setDraft] = useState('')
  const [preview, setPreview] = useState('')
  const [status, setStatus] = useState('')
  const [pending, setPending] = useState(false)
  useEffect(() => {
    void api().then(data => setReleases(data.releases)).catch(() => setStatus('تعذّر الوصول إلى الإدارة.'))
  }, [])
  const run = async (path: string, method: string, body?: string) => {
    setPending(true)
    setStatus('')
    try {
      const result = await api(path, method, body)
      if (method === 'GET') setPreview(JSON.stringify(result, null, 2))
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
    {releases && <>
      <form onSubmit={event => { event.preventDefault(); void run('', 'POST', draft) }}>
        <label htmlFor="draft-catalog">بيانات مسودة المحتوى (JSON)</label>
        <textarea id="draft-catalog" dir="ltr" value={draft} onChange={event => setDraft(event.target.value)} rows={8} required />
        <button className="primary" disabled={pending}>حفظ المسودة</button>
      </form>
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
      {preview && <pre dir="ltr" tabIndex={0}>{preview}</pre>}
    </>}
    <p role="status">{status}</p>
  </section>
}
