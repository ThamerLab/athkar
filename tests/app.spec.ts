import { expect, test } from '@playwright/test'

test('mobile home makes self-programming visible and the catalogue stays display-only', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('ذِكرٌ يتجدّد')
  await page.getByRole('link', { name: 'اصنع شريحتك بنفسك', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('اصنع شريحتك بنفسك')
  await expect(page.locator('code')).toContainText('/n')
  await expect(page.getByRole('link', { name: 'تنزيل QR التجريبي' })).toHaveAttribute('href', /^data:image\/png/)
  await page.goto('/shop/hanger')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('تعليقة السيارة')
  await expect(page.getByText('قريبًا')).toBeVisible()
  await expect(page.getByRole('link', { name: 'اصنع شريحتك بنفسك مجانًا' })).toBeVisible()
  await expect(page.getByRole('button', { name: /شراء|دفع/ })).toHaveCount(0)
})

test('direct reading URL supports manual selection and saved theme', async ({ page }) => {
  await page.goto('/adhkar/travel')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('دعاء السفر')
  await page.getByRole('link', { name: 'افتح المشغّل' }).click()
  await expect(page.getByRole('button', { name: 'دعاء السفر' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('link', { name: 'الإعدادات' }).click()
  await page.getByLabel('المظهر').selectOption('dark')
  await page.reload()
  await expect(page.getByLabel('المظهر')).toHaveValue('dark')
})

test('unavailable recording reports a playback error', async ({ page }) => {
  const url = 'https://example.test/fixture.wav'
  await page.route(url, route => route.abort())
  await page.route('**/catalog.json', route => route.fulfill({ json: {
    version: 'test',
    entries: { morning: [], evening: [], travel: [] },
    recordings: [{ id: 'fixture', category: 'travel', reciter: 'اختبار', url, duration: 10, bytes: 100, version: '1', license: 'test fixture' }],
  } }))
  await page.goto('/play')
  await page.getByRole('button', { name: 'دعاء السفر' }).click()
  await page.getByRole('button', { name: 'تشغيل', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('تعذّر تشغيل الصوت')
})

test('synthetic playback survives navigation and an explicit download plays offline', async ({ context, page }) => {
  const url = 'https://example.test/tone.wav'
  const sampleRate = 8000
  const samples = sampleRate * 12
  const wave = Buffer.alloc(44 + samples * 2)
  wave.write('RIFF', 0)
  wave.writeUInt32LE(wave.length - 8, 4)
  wave.write('WAVEfmt ', 8)
  wave.writeUInt32LE(16, 16)
  wave.writeUInt16LE(1, 20)
  wave.writeUInt16LE(1, 22)
  wave.writeUInt32LE(sampleRate, 24)
  wave.writeUInt32LE(sampleRate * 2, 28)
  wave.writeUInt16LE(2, 32)
  wave.writeUInt16LE(16, 34)
  wave.write('data', 36)
  wave.writeUInt32LE(samples * 2, 40)
  for (let i = 0; i < samples; i++) wave.writeInt16LE(Math.round(1000 * Math.sin(i * 2 * Math.PI * 440 / sampleRate)), 44 + i * 2)
  await page.route(url, route => route.fulfill({ contentType: 'audio/wav', body: wave }))
  await page.route('**/catalog.json', route => route.fulfill({ json: {
    version: 'test',
    entries: { morning: [], evening: [], travel: [] },
    recordings: [{ id: 'tone', category: 'travel', reciter: 'اختبار', url, duration: 12, bytes: wave.length, version: '1', license: 'synthetic test tone' }],
  } }))
  await page.goto('/play')
  await page.getByRole('button', { name: 'دعاء السفر' }).click()
  await page.getByRole('button', { name: 'تشغيل', exact: true }).click()
  await expect(page.getByRole('button', { name: 'إيقاف مؤقت' })).toBeVisible()
  await page.getByRole('link', { name: 'الإعدادات' }).click()
  await expect(page.getByRole('region', { name: 'المشغّل المصغّر' }).getByRole('button', { name: 'إيقاف مؤقت' })).toBeVisible()
  await page.getByRole('button', { name: 'إيقاف مؤقت' }).click()
  await expect(page.getByRole('button', { name: 'تشغيل', exact: true })).toBeVisible()
  await page.getByRole('button', { name: /تنزيل للاستماع دون اتصال/ }).click()
  await expect(page.getByRole('button', { name: 'حذف النسخة المحلية' })).toBeVisible()
  await expect(page.locator('audio')).toHaveAttribute('src', /^blob:/)
  await context.setOffline(true)
  await page.getByRole('button', { name: 'تشغيل', exact: true }).click()
  await expect(page.getByRole('button', { name: 'إيقاف مؤقت' })).toBeVisible()
  await page.getByRole('button', { name: 'حذف النسخة المحلية' }).click()
  await expect(page.getByRole('button', { name: /تنزيل للاستماع دون اتصال/ })).toBeVisible()
})

test('PWA loads the reading shell offline after installation', async ({ context, page }) => {
  await page.goto('/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>(resolve => navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true }))
    }
  })
  await context.setOffline(true)
  await page.goto('/adhkar/travel')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('دعاء السفر')
})
