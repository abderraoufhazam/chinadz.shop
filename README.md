# ChinaDz

منصة SaaS عربية (RTL) لإدارة الشحن من الصين إلى الجزائر عبر المسافرين (المقاول الذاتي)، بنظام اشتراكات مدفوعة وعزل كامل بين المكاتب.

## الأطراف والأدوار
- **admin** (إدارة المنصة): الموافقة على المكاتب، إدارة الاشتراكات، النسخ الاحتياطي، الإحصائيات.
- **manager / staff** (مكتب الصين والجزائر): الزبائن، السلع، المسافرون، التوزيع، التتبع، الفواتير.
- **traveler** (المسافر): يربط حصته ويكوّن ويحدّث مسار التتبع بالصور.
- **الزبون** (بدون حساب): يتتبع شحنته بالكود عبر صفحة عامة.

## التقنيات
- **الواجهة**: React 18 + React Router 6، تُبنى عبر esbuild (`scripts/build.mjs`).
- **الخادم**: Node.js + Express 4 (Serverless عبر `api/index.js`).
- **قاعدة البيانات**: PostgreSQL (Supabase) عبر مكتبة `pg` — اتصال مباشر SQL.
- **المصادقة**: JWT (30 يومًا) + bcrypt + TOTP (2FA لخانة الإدارة).
- **التخزين**: Supabase Storage (دلو `photos` عام + دلو `private` خاص لصور الجوازات).
- **الاستضافة**: Vercel.

## التشغيل محليًا
```bash
npm install
npm run build   # يبني الواجهة إلى public/
npm start       # يشغّل الخادم على http://localhost:3000
```
المتغيرات المطلوبة (تُضبط في بيئة التشغيل، دون كتابة قيم الأسرار هنا):
`DATABASE_URL`, `JWT_SECRET`, `ADMIN_SECRET`, `ADMIN_TOTP_SECRET` (اختياري للـ 2FA), `CRON_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `BASE_URL`.

## بنية المشروع
```
api/index.js          # مدخل Vercel Serverless
client/src/           # واجهة React (صفحات + مكونات)
server/               # Express (app, auth, db, subscription, totp, util + routes/)
scripts/              # build / push-github / backup / restore / backup-test / audit
public/               # ناتج البناء
vercel.json           # إعدادات Vercel + الـ Crons
```

## المصادقة والصلاحيات
- الدخول بالبريد/الهاتف/اسم المستخدم + كلمة سر، أو عبر Google (Gmail).
- خلوة الإدارة تدخل بسر `ADMIN_SECRET` + رمز TOTP (2FA) عند تفعيل `ADMIN_TOTP_SECRET`.
- عزل المكاتب عبر `office_id` في كل استعلامات الخادم؛ والمسارات محمية بـ `requireAuth` + `requireRole` + `requireActiveSubscription`.

## النسخ الاحتياطي والاستعادة (خارج Supabase)
- `node scripts/backup.mjs` — يصدّر **قاعدة البيانات كاملة (المخطط + البيانات، بما فيها password_hash)** و**ملفات Storage** (photos + private)، يضغط ويشفّر (AES-256-GCM) ويحفظ نسخة `.enc` في `BACKUP_DIR`.
- **التخزين السحابي Cloudflare R2 (اختياري)**: عند ضبط `R2_ENDPOINT` و`R2_BUCKET` و`R2_ACCESS_KEY_ID` و`R2_SECRET_ACCESS_KEY`، تُرفع النسخة تلقائيًا بعد تشفيرها محليًا (المفتاح لا يُرفع أبدًا) مع سياسة الاحتفاظ (30/12/12).
- `node scripts/restore.mjs <backup.enc> [--schema=name]` — يفك التشفير ويستعيد (المخطط + البيانات + القيود + المفاتيح الخارجية + التسلسلات).
- `node scripts/backup-test.mjs` — اختبار دورة كاملة (نسخ → فك تشفير → استعادة لمخطط منفصل `v2_restore_test` → مقارنة → تنظيف).
- `node scripts/storage-verify.mjs` — التحقق من سلامة محتوى ملفات Storage بمقارنة SHA-256 مع المصدر الحي.
- مفتاح التشفير: ملف خارجي `BACKUP_KEY_FILE` (لا يُرفع إلى Git أو R2). **احتفظ بنسخة من هذا المفتاح خارج جهازك وخارج التخزين السحابي.**
- سياسة الاحتفاظ: 30 يومية + 12 أسبوعية + 12 شهرية.
- الجدولة اليومية (ساعة 03:30 صباحًا): شغّل مرة واحدة في موجه أوامر خارج بيئة التشغيل:
  ```
  schtasks /Create /TN "ChinaDzBackup" /TR "\"C:\Users\user\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe\" \"C:\Users\user\Documents\deepseek-harness\default-workspace\chinadz\scripts\backup.mjs\"" /SC DAILY /ST 03:30 /F
  ```
  آخر نسخة ناجحة: اقرأ `chinadz-backups\backup-log.json` (أول سجل بحالة `success`).
- النسخ الاحتياطي اليدوي من لوحة الإدارة: `GET /api/admin/backup` (يشمل كل الجداول، ويستبعد `password_hash`).
- **مهم عند الترحيل المحلي**: تطبيق Vercel يتصل بقاعدة البيانات بدور `chinadz_app`. أي جدول/فهرس/تعديل DDL يُنفَّذ محليًا بدور `postgres` يجب نقل ملكيته: `node scripts/fix-table-ownership.mjs` (يُشغَّل بدور postgres بعد الترحيل/الصيانة). `app_settings.schema_version` يسرّع البدء البارد (الإصدار الحالي **4**).
- **ترحيل v4**: أُزيلت جداول مكوّنات قديمة غير مستخدمة نهائيًا؛ `schema_version=4`. النسخ الاحتياطي يسرد المجلدات المتداخلة في Storage (مثل `branding/`). الترقية من الإصدار 3 تُنفَّذ عبر إجراء صيانة مُتحكَّم به يمنع أي نسخة قديمة من التطبيق من إعادة إنشاء الجداول المحذوفة أثناء النشر.

## الـ Crons (Vercel)
- `/api/health` يوميًا 07:00 UTC (نبضة لإبقاء قاعدة البيانات دافئة).
- `/api/cron/notifications` يوميًا 08:00 UTC (إشعارات انتهاء الاشتراكات) — **محمي برأس `Authorization: Bearer $CRON_SECRET`** الذي يرسله Vercel تلقائيًا عند ضبط `CRON_SECRET`.

## الاختبار
- `node scripts/audit.mjs` — فحص شامل ضد النسخة المنشورة.
- `node scripts/backup-test.mjs` — اختبار النسخ/الاستعادة.
