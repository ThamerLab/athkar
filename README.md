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

## الإدارة والتشغيل التجريبي

بعد البناء يمكن تشغيل العامل محليًا عبر `npx wrangler dev --local`. يستجيب المسار العام للفهرس الثابت عند غياب الربط السحابي. مسارات NFC وQR المؤقتة تعيد التوجيه إلى `/play`، وتُستثنى من كاش PWA.

تتطلب إدارة المحتوى ربط `DB` لترحيلات D1 في `migrations/` وربط `DRAFTS` و`PUBLICATION` بمخزنين خاصين، وضبط `ACCESS_ISSUER` و`ACCESS_AUDIENCE` و`ADMIN_ORIGIN` من إعدادات النشر. امنح الأدوار لمعرّفات Access المعتمدة. يحتاج التسجيل العام إلى نطاق أصول صوتية مستقل عن مخازن المسودات والفهرس. لم تُختبر هذه الربوط على حساب Cloudflare فعلي بعد. اختبارات النشر المحلية تستخدم JWT موقّعًا وتجهيزات SQLite ومخزن كائنات اختباريًا.

تُنشأ المسودة في المخزن الخاص، ويعتمدها مراجع مستقل، ثم يستطيع المالك تفعيل اللقطة أو استرجاع إصدارها. عند تعذر قراءة اللقطة الحالية يجرب العامل الإصدار السابق أولًا، ثم يرجع للفهرس المرفق مع البناء. تحرير الروابط والدفعات والهوية والكتالوج من الإدارة وإدارة رفع الملفات متطلبات مفتوحة.

يمكن للعامل قراءة وجهات الروابط من `links/current.json` ثم `links/previous.json` في مخزن النشر. عند غيابهما أو رفض الوجهة يعود إلى `/play`. يسمح `LINK_ORIGINS` من إعدادات النشر بأصول HTTPS معتمدة مفصولة بفواصل. لا تمرر البوابة معاملات أو مسارات إدارة أو توجيهات متسلسلة إلى روابط الدخول.
