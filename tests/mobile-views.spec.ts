import { expect, test } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

test.use({ viewport: { width: 390, height: 844 }, colorScheme: 'light', serviceWorkers: 'block' })

test('mobile views expose public navigation and authenticated editor controls', async ({ page }) => {
  await page.route('**/api/admin/releases', route => route.fulfill({ json: { releases: [
    { id: 'preview-draft', status: 'draft' },
  ] } }))
  await page.route('**/api/admin/links', route => route.fulfill({ json: {
    routes: [{ path: '/n/c', destination: '/play' }, { path: '/q/c', destination: '/play' }],
  } }))
  await page.route('**/api/admin/batches', route => route.fulfill({ json: { batches: [] } }))
  const folder = process.env.ATHKAR_SCREENSHOT_DIR
  if (folder) await mkdir(folder, { recursive: true })
  for (const { url, filename, expected } of [
    { url: '/', filename: 'home', expected: 'ذِكرٌ يتجدّد، وأثرٌ يبقى.' },
    { url: '/play', filename: 'player', expected: /أذكار/ },
    { url: '/make-your-own', filename: 'self-programming', expected: 'اصنع شريحتك بنفسك' },
    { url: '/admin', filename: 'admin', expected: 'إدارة إصدارات المحتوى' },
  ]) {
    await page.goto(url)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(expected)
    if (filename === 'admin') await expect(page.getByRole('button', { name: 'حفظ مسودة الإصدار' })).toBeVisible()
    if (filename === 'self-programming') await expect(page.getByRole('link', { name: 'تنزيل QR التجريبي' })).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    if (folder) await page.screenshot({ path: join(folder, filename + '.png'), fullPage: true })
  }
})
