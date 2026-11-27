# واذكر · WATHKUR

مشروع يسهّل الوصول إلى الأذكار مجانًا عبر رابط مباشر أو شريحة NFC ذاتية البرمجة أو QR. الاسم والنطاق الحاليان للتطوير.

## التشغيل المحلي

استخدم إصدار Node في [.node-version](.node-version)، ثم نفّذ من جذر المستودع.

```sh
npm ci
npm run dev
npm run build
npm test
npx playwright install chromium
npm run test:browser
```

تقرأ الواجهة بيانات التطوير من `public/catalog.json`، والملف فارغ إلى حين اعتماد المحتوى. يولّد اختبار المتصفح نغمة اصطناعية داخليًا لاختبار المشغّل، ولا تدخل في مخرجات البناء. يمكن تعيين مسار Chromium المثبّت محليًا عبر `PLAYWRIGHT_CHROMIUM_EXECUTABLE`.

[المتطلبات](docs/athkar-project-v3.3.md) · [المعمارية](docs/ARCHITECTURE.md) · [المراحل](TASKS.md) · [القرارات](DECISIONS.md)

## Local development

Use the Node version in `.node-version`. Run `npm ci`, then `npm run dev`. Use `npm run build` and `npm test` for verification. After installing Chromium for Playwright, run `npm run test:browser`. The development catalog stays empty until content approval.
