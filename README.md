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

## الـ Crons (Vercel)
- `/api/health` يوميًا 07:00 UTC (نبضة لإبقاء قاعدة البيانات دافئة).
- `/api/cron/notifications` يوميًا 08:00 UTC (إشعارات انتهاء الاشتراكات) — **محمي برأس `Authorization: Bearer $CRON_SECRET`** الذي يرسله Vercel تلقائيًا عند ضبط `CRON_SECRET`.

## التوقيع الإلكتروني وإثبات الاستلام (المرحلة 9)
- ثلاث عمليات فقط تتطلب توقيعًا: **مكتب الصين ← المسافر** (`deliver-goods` / `handover` / إنشاء حصة توزيع)، **المسافر ← مكتب الجزائر** (`confirm-arrival`)، **مكتب الجزائر ← الزبون** (`deliver`). وضع السلعة في مكتب الصين لا يتطلب توقيعًا.
- طريقتان: توقيع على هاتف الموظف (Canvas) أو رابط QR مؤقت (صفحة `/sign/:token` عامة بلا حساب، صلاحية 15 دقيقة افتراضيًا عبر `SIGN_TTL_SECONDS`، مرتبط بشحنة وعملية واحدة، يُستخدم مرة واحدة).
- الإثباتات تُحفظ في جدولي `evidence` و`signature_requests`، وصورة التوقيع في Storage خاص (`private/signatures/<office_id>/…`) ولا تُقدَّم عبر روابط عامة؛ تُقرأ عبر `GET /api/evidence/:id` للمخوّلين فقط.
- PDF الإثبات: ورقة A4 بهوية المكتب تُطبع/تُحفظ PDF من نافذة الطباعة (زر «طباعة / حفظ PDF»).
- الاختبارات: `node scripts/evidence-test.mjs` (API)، `node scripts/evidence-expiry-test.mjs` (انتهاء QR)، `node scripts/evidence-ui-test.mjs` (متصفح/جوال/PDF)، `node scripts/evidence-prod-test.mjs` (الإنتاج HTTPS).
- **مهم عند الترحيل المحلي**: تطبيق Vercel يتصل بقاعدة البيانات بدور `chinadz_app`. أي جدول/فهرس جديد يُنشأ محليًا بدور `postgres` يجب نقل ملكيته: `node scripts/fix-table-ownership.mjs` (يُشغَّل بدور postgres بعد الترحيل). تمت إضافة `app_settings.schema_version` لتسريع البدء البارد وتفادي إعادة DDL عند كل طلب.
- **المراجعة الأمنية (v3، `schema_version=3`)**: قيود `evidence` ← shipments/offices/allocations أصبحت `ON DELETE RESTRICT` (لا يُحذف إثبات بحذف شحنة/مكتب/حصة) وعمليات الحذف عبر API داخل معاملة واحدة؛ منع ارتداد حالات الشحنات الموقّعة عبر `/status` أو تعديل الحصص؛ الإثبات الملغى لا يُستخدم كإثبات صالح (ويظهر بوسم واضح في السجل وPDF)؛ حراسة QR عند تعطيل حساب الموظف؛ إلغاء صلاحيات `anon`/`authenticated`/`service_role` عن جدولي الإثباتات؛ النسخ الاحتياطي يسرد مجلدات Storage المتداخلة (`signatures/` و`branding/`)؛ توحيد `initDb` للطلبات المتزامنة.
- ملاحظة: `restore.mjs --restore-storage` ما زال غير منفّذ (تحذير فقط)؛ استعادة صور التوقيع من النسخة تتم يدويًا/بأداة لاحقة.

## الاختبار
- `node scripts/audit.mjs` — فحص شامل ضد النسخة المنشورة.
- `node scripts/backup-test.mjs` — اختبار النسخ/الاستعادة.
- `node scripts/evidence-test.mjs` — اختبارات API للتوقيع والإثباتات (153 فحصًا).
- `node scripts/evidence-expiry-test.mjs` — اختبار انتهاء صلاحية QR فعليًا.
- `node scripts/evidence-ui-test.mjs` — اختبار الواجهة (متصفح سطح مكتب + جوال + توقيع بالإصبع + PDF).
- `node scripts/evidence-security-test.mjs` — اختبار المراجعة الأمنية (حماية الحذف RESTRICT، مسارات الحالة، الإلغاء، QR تزامن/معدل/هاش، تعويض الرفع، النسخ الاحتياطي المتداخل، صلاحيات DB).
- `node scripts/evidence-void-ui-test.mjs` — اختبار واجهة الإثبات الملغى (لقطات السجل وورقة PDF).
- `node scripts/evidence-prod-test.mjs` — اختبار الإنتاج الحي عبر HTTPS مع تنظيف كامل.
