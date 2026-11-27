import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, NavLink, Route, Routes, useMatch, useParams } from 'react-router-dom'
import { categories, emptyCatalog, minutes, suggested, validateCatalog, type Category, type Recording } from './catalog'
import { deleteDownload, download, loadDownload } from './downloads'
import { siteOrigin } from './identity'
import { defaultSite, type Product as ProductData } from './site'
import '@fontsource-variable/noto-sans-arabic'
import './style.css'

const Admin = lazy(() => import('./Admin'))

function usePreference(key: string, fallback: string) {
  const [value, setValue] = useState(() => {
    try { return localStorage.getItem(key) ?? fallback } catch { return fallback }
  })
  useEffect(() => {
    try { localStorage.setItem(key, value) } catch { /* Storage can be disabled. */ }
  }, [key, value])
  return [value, setValue] as const
}

function Player({ recording }: { recording?: Recording }) {
  const audio = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [position, setPosition] = useState(0)
  const [error, setError] = useState(false)
  const [saved, setSaved] = useState<Blob | null>(null)
  const [localUrl, setLocalUrl] = useState<string>()
  const [progress, setProgress] = useState<number>()
  const [downloadMessage, setDownloadMessage] = useState('')
  const downloadOperation = useRef<AbortController>(null)
  useEffect(() => {
    if (!recording) return
    let active = true
    void loadDownload(recording).then(blob => {
      if (active && blob?.size === recording.bytes) setSaved(blob)
    }).catch(() => {})
    return () => { active = false; downloadOperation.current?.abort() }
  }, [recording])
  useEffect(() => {
    if (!saved) { setLocalUrl(undefined); return }
    const url = URL.createObjectURL(saved)
    setLocalUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [saved])
  const toggle = () => {
    const element = audio.current
    if (!element) return
    if (element.paused) {
      setError(false)
      void element.play().catch(() => setError(true))
    } else element.pause()
  }
  const seek = (time: number) => {
    const element = audio.current
    if (element && Number.isFinite(element.duration)) {
      element.currentTime = Math.max(0, Math.min(time, element.duration))
    }
  }
  useEffect(() => {
    if (!recording || !('mediaSession' in navigator)) return
    const session = navigator.mediaSession
    session.metadata = new MediaMetadata({ title: categories[recording.category], artist: recording.reciter })
    session.setActionHandler('play', () => { void audio.current?.play().catch(() => setError(true)) })
    session.setActionHandler('pause', () => audio.current?.pause())
    return () => {
      session.metadata = null
      session.setActionHandler('play', null)
      session.setActionHandler('pause', null)
    }
  }, [recording])
  if (!recording) return <p className="notice">سيظهر التسجيل هنا بعد اعتماده.</p>
  return <div className="player">
    <audio ref={audio} src={localUrl ?? recording.url} preload="none" onPlay={() => setPlaying(true)}
      onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
      onError={() => setError(true)} onTimeUpdate={() => setPosition(audio.current?.currentTime ?? 0)} />
    <div className="controls">
      <button onClick={toggle} className="button primary">{playing ? 'إيقاف مؤقت' : 'تشغيل'}</button>
      <button onClick={() => seek(position - 15)} aria-label="تأخير ١٥ ثانية">−١٥</button>
      <button onClick={() => seek(position + 15)} aria-label="تقديم ١٥ ثانية">+١٥</button>
    </div>
    <input aria-label="موضع التشغيل" type="range" min="0" max={recording.duration} value={position}
      onChange={event => seek(event.currentTarget.valueAsNumber)} />
    {'caches' in window && <div className="controls">
      {saved ? <button onClick={() => { void deleteDownload(recording).then(() => {
        setSaved(null); setDownloadMessage('حُذفت النسخة المحلية.')
      }).catch(() => setDownloadMessage('تعذّر حذف النسخة المحلية.')) }}>حذف النسخة المحلية</button>
      : progress !== undefined ? <>
        <progress aria-label="تقدم التنزيل" max={recording.bytes} value={progress} />
        <button onClick={() => downloadOperation.current?.abort()}>إلغاء التنزيل</button>
      </> : <button onClick={() => {
        setProgress(0)
        setDownloadMessage('')
        const controller = new AbortController()
        downloadOperation.current = controller
        void download(recording, controller.signal, setProgress).then(blob => {
          setSaved(blob); setDownloadMessage('التسجيل متاح على هذا الجهاز.')
        }).catch(() => setDownloadMessage(controller.signal.aborted
          ? 'أُلغي التنزيل.' : 'تعذّر تنزيل التسجيل كاملًا.'))
          .finally(() => { setProgress(undefined); downloadOperation.current = null })
      }}>تنزيل للاستماع دون اتصال ({(recording.bytes / 1024).toFixed(0)} كيلوبايت)</button>}
      <span role="status">{downloadMessage}</span>
    </div>}
    {error && <p role="alert">تعذّر تشغيل الصوت. تحقق من الاتصال وحاول مرة أخرى.</p>}
  </div>
}

function App() {
  const [catalog, setCatalog] = useState(emptyCatalog)
  const identity = catalog.identity ?? defaultSite.identity
  const products = (catalog.products ?? defaultSite.products).filter(product => product.visible)
  const [start, setStart] = usePreference('morning-start', '')
  const [end, setEnd] = usePreference('morning-end', '')
  const [theme, setTheme] = usePreference('theme', 'system')
  const [reciter, setReciter] = usePreference('reciter', '')
  const [now, setNow] = useState(() => new Date())
  const [selection, setSelection] = useState<Category>()
  const [copied, setCopied] = useState(false)
  const morningStart = start || catalog.schedule?.start || '04:00'
  const morningEnd = end || catalog.schedule?.end || '16:00'
  const active = selection ?? suggested(now, morningStart, morningEnd)
  const playPage = useMatch('/play')
  const [playingRecording, setPlayingRecording] = useState<Recording>()
  const playerRecording = playPage ? undefined : playingRecording
  const recordings = catalog.recordings.filter(item => item.category === active)
  const recording = recordings.find(item => item.reciter === reciter) ?? recordings[0]
  useEffect(() => {
    if (playPage) setPlayingRecording(recording)
  }, [playPage?.pathname, recording])
  const pageIntro = (key: keyof NonNullable<typeof catalog.pages>) => catalog.pages?.[key] &&
    <p className="managed-copy">{catalog.pages[key]}</p>
  const nfcUrl = new URL('/n', siteOrigin).href
  const qrUrl = new URL('/q', siteOrigin).href
  const [qr, setQr] = useState('')
  const selfProgramming = useMatch('/make-your-own')
  useEffect(() => {
    if (!selfProgramming) return
    let current = true
    void import('qrcode').then(({ toDataURL }) => toDataURL(qrUrl, { width: 768, margin: 4 }))
      .then(image => { if (current) setQr(image) }).catch(() => { if (current) setQr('') })
    return () => { current = false }
  }, [selfProgramming?.pathname, qrUrl])
  useEffect(() => {
    const controller = new AbortController()
    fetch('/catalog.json', { signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(value => { if (validateCatalog(value)) setCatalog(value) })
      .catch(() => { /* Keep the available snapshot. */ })
    const timer = window.setInterval(() => setNow(new Date()), 1000 * 15)
    return () => { controller.abort(); window.clearInterval(timer) }
  }, [])
  useEffect(() => { document.documentElement.dataset.theme = theme }, [theme])
  useEffect(() => {
    document.title = identity.arabic
    for (const [name, color] of Object.entries(identity.colors)) {
      document.documentElement.style.setProperty('--brand-' + name, color)
    }
  }, [identity])
  const categoryLinks = <div className="category-links">{Object.entries(categories).map(([key, title]) =>
    <Link className="button" key={key} to={'/adhkar/' + key}>{title}<span aria-hidden="true">←</span></Link>
  )}</div>
  const choose = (category: Category) => { setSelection(category) }
  const texts = (category: Category) => catalog.entries[category].length ?
    <ol className="entries">{catalog.entries[category].map(entry => <li key={entry.id}>
      <p>{entry.text}</p><small>{entry.source} · عدد التكرار: {entry.repetitions}</small>
    </li>)}</ol> : <p className="notice">تظهر النصوص والمراجع بعد اعتمادها.</p>

  function Reading() {
    const { category } = useParams()
    if (!category || !Object.hasOwn(categories, category)) return <><h1>المكتبة</h1>{categoryLinks}</>
    const key = category as Category
    return <><h1>{categories[key]}</h1><Link className="button primary" to="/play" onClick={() => choose(key)}>افتح المشغّل</Link>{texts(key)}</>
  }
  return <>
    <a className="skip" href="#content">انتقل إلى المحتوى</a>
    <header className="site-header"><div className="shell header-inner">
      <Link className="wordmark" to="/"><span className="mark" aria-hidden="true">✧</span><span>{identity.arabic}<small>{identity.english}</small></span></Link>
      <nav aria-label="التنقل الرئيسي">
        <NavLink to="/adhkar">المكتبة</NavLink><NavLink to="/make-your-own">اصنع شريحتك</NavLink>
        <NavLink to="/shop">الكتالوج</NavLink><NavLink to="/settings">الإعدادات</NavLink>
      </nav>
    </div></header>
    <main id="content" className="shell">
      <Routes>
        <Route path="/" element={<>
          <section className="hero">
            <div className="hero-copy">
              <h1>{identity.tagline}</h1>
              <p>أذكار الصباح والمساء ودعاء السفر، للقراءة والاستماع في البيت أو قبل الانطلاق.</p>
              <div className="actions">
                <Link to="/play" className="button light">افتح المشغّل <span className="play-icon" aria-hidden="true" /></Link>
                <Link to="/make-your-own" className="hero-guide">اصنع شريحتك بنفسك <span aria-hidden="true">←</span></Link>
              </div>
            </div>
            <div className="hero-arch" aria-hidden="true"><span /><span /><span /></div>
          </section>
          <section className="home-guide" aria-labelledby="home-guide-title">
            <div className="tag-art" aria-hidden="true"><span className="tag-hole" /><span className="tag-coil" /></div>
            <div>
              <h2 id="home-guide-title">شريحتك تبدأ برابط</h2>
              <p>اكتب الرابط على شريحة NFC عامة أو اطبع رمز QR.</p>
              <Link className="text-link" to="/make-your-own">دليل البرمجة المجاني <span aria-hidden="true">←</span></Link>
            </div>
          </section>
          <section className="home-library" aria-labelledby="home-library-title">
            <div className="home-library-head">
              <h2 id="home-library-title">مكتبة الأذكار</h2>
              <Link to="/play">اقتراح الآن · {categories[active]}</Link>
            </div>
            {categoryLinks}
          </section>
        </>} />
        <Route path="/play" element={<section className="page listening-page">
          <h1>{categories[active]}</h1>
          <div className="tabs" aria-label="اختر الذكر">{Object.entries(categories).map(([key, title]) =>
            <button key={key} aria-pressed={active === key} onClick={() => choose(key as Category)}>{title}</button>
          )}<button aria-pressed={!selection} onClick={() => setSelection(undefined)}>تلقائي</button></div>
          {recordings.length > 1 && <label>القارئ <select value={recording?.reciter} onChange={event => setReciter(event.target.value)}>
            {[...new Set(recordings.map(item => item.reciter))].map(name => <option key={name}>{name}</option>)}
          </select></label>}
          <p className="notice">استخدم الهاتف عند التوقف وفي مكان آمن.</p>
        </section>} />
        <Route path="/adhkar/:category?" element={<Reading />} />
        <Route path="/make-your-own" element={<section className="page"><h1>اصنع شريحتك بنفسك</h1>{pageIntro('self')}
          <p>تحتاج شريحة NFC عامة من نوع NTAG213 أو NTAG215. استخدم شريحة مخصصة للأسطح المعدنية عند الحاجة.</p>
          <p className="notice">هذا عنوان تطوير مؤقت. استخدمه في التجارب المحلية فقط، وتجنّب القفل الدائم والتوزيع.</p>
          <code dir="ltr">{nfcUrl}</code>{' '}
          <button onClick={() => { void navigator.clipboard.writeText(nfcUrl).then(() => setCopied(true)).catch(() => setCopied(false)) }}>نسخ الرابط</button>
          <span role="status">{copied ? ' تم النسخ' : ''}</span>
          <ol className="guide-steps">
            <li><strong>اختر الشريحة</strong><p>استخدم NTAG213 أو NTAG215. للسيارة، تحقق من مواصفات الحرارة واللاصق. اختر طبقة Anti-Metal للأسطح المعدنية.</p></li>
            <li><strong>افتح NFC Tools</strong><p>على أندرويد، فعّل NFC في الإعدادات إذا لزم. على آيفون، قرّب أعلى الهاتف من الشريحة عندما يطلب التطبيق الكتابة.</p></li>
            <li><strong>اكتب الرابط</strong><p>اختر <bdi>Write → Add a record → URL/URI</bdi>، ألصق الرابط، ثم اضغط <bdi>Write</bdi> وقرّب الهاتف من الشريحة.</p></li>
            <li><strong>جرّبها على الهاتفين</strong><p>افتح الإشعار أو الرابط وجرّب الوصول للمشغّل. للقفل الدائم أثر لا يمكن التراجع عنه عادةً. اترك الشريحة التجريبية قابلة للكتابة.</p></li>
          </ol>
          <p>تخزن الشريحة الرابط فقط ولا تحتاج بطارية. تستطيع فتح الرابط مباشرة ومشاركته.</p>
          {qr && <figure className="qr"><img src={qr} width="172" height="172" alt="رمز QR لرابط التطوير المؤقت" />
            <figcaption>رمز تجريبي · غير مخصص للتوزيع</figcaption>
            <a className="button" href={qr} download="development-qr.png">تنزيل QR التجريبي</a>
          </figure>}
          <a className="text-link" href={qrUrl}>رابط QR التجريبي</a>
        </section>} />
        <Route path="/settings" element={<section className="page"><h1>الإعدادات</h1>
          <div className="settings"><label>بداية اختيار الصباح <input type="time" value={morningStart} onChange={e => { if (minutes(e.target.value) !== null && e.target.value !== morningEnd) setStart(e.target.value) }} /></label>
          <label>بداية اختيار المساء <input type="time" value={morningEnd} onChange={e => { if (minutes(e.target.value) !== null && e.target.value !== morningStart) setEnd(e.target.value) }} /></label>
          <label>المظهر <select value={theme} onChange={e => setTheme(e.target.value)}><option value="system">حسب الجهاز</option><option value="light">فاتح</option><option value="dark">داكن</option></select></label></div>
          <p>يستخدم الاختيار التلقائي توقيت جهازك. يمكنك اختيار الأذكار يدويًا من المشغّل.</p>
        </section>} />
        <Route path="/shop" element={<section className="page"><h1>الكتالوج</h1><div className="home-grid">
          {products.map(product => <Link key={product.slug} className="card" to={'/shop/' + product.slug}><h2>{product.name}</h2><p>قريبًا</p></Link>)}</div>
          <Link className="button primary" to="/make-your-own">اصنع شريحتك بنفسك مجانًا</Link>
        </section>} />
        <Route path="/shop/:product" element={<Product products={products} />} />
        <Route path="/reciters" element={<><h1>القراء</h1>{[...new Set(catalog.recordings.map(item => item.reciter))].map(name => <p key={name}>{name}</p>)}
          {!catalog.recordings.length && <p>تظهر قائمة القراء بعد اعتماد التسجيلات.</p>}</>} />
        <Route path="/about" element={<><h1>{identity.arabic}</h1><p>{identity.description}</p>{pageIntro('about')}</>} />
        <Route path="/guide" element={<section className="page"><h1>طريقة الاستخدام</h1>{pageIntro('guide')}
          <ol className="guide-steps">
            <li><strong>افتح صفحة الاستماع</strong><p>قرّب أعلى آيفون من الشريحة واضغط الإشعار. على أندرويد قد تحتاج لتفعيل NFC وتجربة الجزء الخلفي من الهاتف. يمكنك أيضًا فتح رابط مباشر أو مسح QR بالكاميرا.</p></li>
            <li><strong>اضغط تشغيل</strong><p>يمكنك تغيير الأذكار من المشغّل. عند اتصال السيارة بالبلوتوث يستخدم الهاتف مخرج الصوت الحالي. استخدم الهاتف بعد التوقف.</p></li>
            <li><strong>حمّل تسجيلًا للاستخدام دون اتصال</strong><p>عند توفر التسجيل، اضغط تنزيل في المشغّل وانتظر اكتماله. يمكنك حذفه من الموضع نفسه. قد يفرغ النظام مساحة تخزين الموقع.</p></li>
            <li><strong>أضف التطبيق إلى شاشتك الرئيسية</strong><p>في Safari افتح قائمة المشاركة ثم اختر إضافة إلى الشاشة الرئيسية. في Chrome افتح القائمة وابحث عن تثبيت التطبيق أو إضافة إلى الشاشة الرئيسية حسب جهازك.</p></li>
          </ol><Link className="button primary" to="/make-your-own">اصنع شريحتك بنفسك</Link>
        </section>} />
        <Route path="/faq" element={<><h1>الأسئلة الشائعة</h1>{pageIntro('faq')}<details><summary>هل أحتاج حسابًا للاستماع؟</summary><p>الاستماع مجاني ودون تسجيل.</p></details></>} />
        <Route path="/privacy" element={<><h1>الخصوصية</h1><p>يحفظ المتصفح تفضيلات التوقيت والمظهر والقارئ على جهازك.</p></>} />
        <Route path="/contribute" element={<><h1>المساهمة</h1>{pageIntro('contribute')}<p>تُوثّق آلية المساهمة عند إتاحة المستودع.</p></>} />
        <Route path="/admin/*" element={<Suspense fallback={<p role="status">تحميل الإدارة…</p>}><Admin /></Suspense>} />
        <Route path="*" element={<><h1>الصفحة غير موجودة</h1><Link to="/">العودة للرئيسية</Link></>} />
      </Routes>
      {(playPage || playerRecording) && <section className={playPage ? 'page' : 'mini'} aria-label={playPage ? 'مشغّل الصوت' : 'المشغّل المصغّر'}>
        {!playPage && playerRecording && <Link to="/play">{categories[playerRecording.category]} ←</Link>}
        <Player key={(playPage ? recording : playerRecording)?.id} recording={playPage ? recording : playerRecording} />
        {playPage && texts(active)}
      </section>}
    </main>
    <footer className="shell site-footer"><span>{identity.arabic} · {identity.description}</span>
      <nav aria-label="روابط إضافية"><Link to="/guide">طريقة الاستخدام</Link><Link to="/about">عن المشروع</Link><Link to="/privacy">الخصوصية</Link></nav>
    </footer>
  </>
}

function Product({ products }: { products: ProductData[] }) {
  const { product } = useParams()
  const item = products.find(candidate => candidate.slug === product)
  if (!item) return <><h1>المنتج غير موجود</h1><Link to="/shop">العودة إلى الكتالوج</Link></>
  return <section className="page"><h1>{item.name}</h1><p>قريبًا</p><p>{item.description}</p>
    {item.specifications && <p>{item.specifications}</p>}
    <Link className="button primary" to="/make-your-own">اصنع شريحتك بنفسك مجانًا</Link>
  </section>
}

createRoot(document.getElementById('root')!).render(<BrowserRouter><App /></BrowserRouter>)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js').catch(() => {
    // Online listening remains available if installation fails.
  })
}
