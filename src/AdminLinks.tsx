import { useEffect, useState } from 'react'
import { siteOrigin } from './identity'

type Route = { path: string; destination: string }
type Batch = { id: string; supplier: string; product: string; quantity: number; final_url: string; qr_url: string; design_version: string; inspection: string; approved_at?: string; locked_at?: string }
async function request(resource: string, payload?: object) {
  const response = await fetch('/api/admin/' + resource, payload ? {
    method: 'POST', body: JSON.stringify(payload), headers: { 'Content-Type': 'application/json', 'X-Admin-Request': '1' },
  } : undefined)
  if (!response.ok) throw Error(String(response.status))
  return response.json()
}

export default function AdminLinks() {
  const [routes, setRoutes] = useState<Route[]>()
  const [batches, setBatches] = useState<Batch[]>([])
  const [message, setMessage] = useState('')
  const [qr, setQr] = useState<{ png: string; svg: string }>()
  const [busy, setBusy] = useState(false)
  const reload = async () => {
    const [links, records] = await Promise.all([request('links'), request('batches')])
    setRoutes(links.routes)
    setBatches(records.batches)
  }
  useEffect(() => { void reload().catch(() => {}) }, [])
  const save = async (resource: string, data: object) => {
    setBusy(true)
    try { await request(resource, data); await reload(); setMessage('تم الحفظ.') }
    catch (error) { setMessage(error instanceof Error && error.message === '428' ? 'أعد تسجيل الدخول إلى Access لتعديل الوجهة.' : 'تعذّر الحفظ. تحقق من المدخلات والصلاحيات.') }
    finally { setBusy(false) }
  }
  if (!routes) return null
  const downloadCsv = () => {
    const cell = (value: unknown) => {
      const text = String(value ?? '')
      const safe = /^[\s]*[=+@-]|^[\t\r\n]/.test(text) ? "'" + text : text
      return '"' + safe.replaceAll('"', '""') + '"'
    }
    const rows = [['id', 'product', 'quantity', 'nfc_url', 'qr_url', 'design', 'approved_at', 'locked_at'],
      ...batches.map(batch => [batch.id, batch.product, batch.quantity, batch.final_url, batch.qr_url,
        batch.design_version, batch.approved_at, batch.locked_at])]
    const url = URL.createObjectURL(new Blob(['\ufeff' + rows.map(row => row.map(cell).join(',')).join('\r\n')], {
      type: 'text/csv;charset=utf-8',
    }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'batch-register.csv'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const makeQr = async (path: string) => {
    const { toDataURL, toString } = await import('qrcode')
    const url = new URL(path, siteOrigin).href
    const [png, svg] = await Promise.all([toDataURL(url, { width: 768 }), toString(url, { type: 'svg' })])
    setQr({ png, svg: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) })
  }
  return <>
    <details><summary>روابط NFC وQR</summary><div className="admin-fields">
      {routes.map(route => <form key={route.path} className="admin-fields" onSubmit={event => {
        event.preventDefault()
        if (window.confirm('تغيير وجهة هذا الرابط الدائم؟')) void save('links', { path: route.path, destination: new FormData(event.currentTarget).get('destination') })
      }}>
        <label><bdi>{route.path}</bdi><input dir="ltr" name="destination" required defaultValue={route.destination} key={route.destination} /></label>
        <div className="controls">
          <button disabled={busy}>حفظ الوجهة</button>
          <button type="button" disabled={busy} onClick={() => void save('links', { path: route.path, restore: true })}>استعادة</button>
          <button type="button" onClick={() => void navigator.clipboard.writeText(new URL(route.path, siteOrigin).href)
            .then(() => setMessage('تم نسخ الرابط.')).catch(() => setMessage('تعذّر نسخ الرابط.'))}>نسخ الرابط</button>
          <button type="button" onClick={() => void makeQr(route.path).catch(() => setMessage('تعذّر توليد QR.'))}>QR تجريبي</button>
        </div>
      </form>)}
      {qr && <figure className="qr">
        <img src={qr.png} width="124" height="124" alt="رمز QR لرابط التطوير" />
        <figcaption>رمز تجريبي · غير مخصص للتوزيع</figcaption>
        <div className="controls"><a className="button" download="development-qr.png" href={qr.png}>تنزيل PNG</a>
          <a className="button" download="development-qr.svg" href={qr.svg}>تنزيل SVG</a></div>
      </figure>}
    </div></details>
    <details><summary>دفعات التصنيع</summary><div className="admin-fields">
      <form className="admin-fields" onSubmit={event => {
        event.preventDefault()
        const input = Object.fromEntries(new FormData(event.currentTarget))
        void save('batches', { ...input, quantity: Number(input.quantity) })
      }}>
        <label>المورد<input name="supplier" required maxLength={150} /></label>
        <label>المنتج<select name="product"><option value="hanger">تعليقة</option><option value="sticker">ملصق</option></select></label>
        <label>الكمية<input name="quantity" required type="number" min="1" max="100000" /></label>
        <label>إصدار التصميم<input name="design" required pattern="[a-zA-Z0-9_-]{1,80}" /></label>
        <label>نتيجة الفحص<textarea name="inspection" maxLength={1000} /></label>
        <button disabled={busy}>تسجيل دفعة تجريبية</button>
      </form>
      {batches.length > 0 && <button type="button" onClick={downloadCsv}>تنزيل سجل الدفعات CSV</button>}
      {batches.map(batch => <article className="card" key={batch.id}><h3>{batch.supplier}</h3>
        <p>{batch.quantity} قطعة · {batch.design_version}</p><code dir="ltr">{batch.final_url}</code>
        <p>{batch.locked_at ? 'سُجّل القفل' : batch.approved_at ? 'معتمدة' : 'بانتظار الاعتماد'}</p>
        {!batch.locked_at && <button disabled={busy} onClick={() => {
          if (window.confirm(batch.approved_at ? 'هل قُفلت الشرائح فعليًا بعد الفحص؟' : 'هل اعتُمدت العينات والنطاق ومواصفات الدفعة؟')) {
            void save('batches/' + batch.id + (batch.approved_at ? '/lock' : '/approve'), {})
          }
        }}>{batch.approved_at ? 'سجّل القفل الفعلي' : 'اعتماد الدفعة'}</button>}
      </article>)}
    </div></details>
    <p role="status">{message}</p>
  </>
}
