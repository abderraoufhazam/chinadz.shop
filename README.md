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
- `node scripts/backup.mjs` — يصدّر **قاعدة البيانات كاملة (المخطط + البيانات)** و**ملفات Storage** (photos + private)، يضغط ويشفّر (AES-256-GCM) ويحفظ نسخة `.enc` في `BACKUP_DIR`.
- مفتاح التشفير: ملف خارجي `BACKUP_KEY_FILE` (لا يُرفع إلى Git). **احتفظ بنسخة من هذا المفتاح خارج جهازك وخارج التخزين السحابي.**
- `node scripts/restore.mjs <backup.enc> [--schema=name]` — يفك التشفير ويستعيد.
- `node scripts/backup-test.mjs` — اختبار دورة كاملة (نسخ → فك تشفير → استعادة لمخطط منفصل `v2_restore_test` → مقارنة → تنظيف).
- سياسة الاحتفاظ: 30 يومية + 12 أسبوعية + 12 شهرية.
- الجدولة اليومية: أنشئ مهمة Windows Task Scheduler بالأمر (في طرفية خارج بيئة التشغيل):
  ```
  schtasks /Create /TN "ChinaDzBackup" /TR "\"<node.exe>\" \"<المسار>\chinadz\scripts\backup.mjs\"" /SC DAILY /ST 03:30 /F
  ```
- النسخ الاحتياطي اليدوي من لوحة الإدارة: `GET /api/admin/backup` (يشمل كل الجداول، ويستبعد `password_hash`).

## الـ Crons (Vercel)
- `/api/health` يوميًا 07:00 UTC (نبضة لإبقاء قاعدة البيانات دافئة).
- `/api/cron/notifications` يوميًا 08:00 UTC (إشعارات انتهاء الاشتراكات) — **محمي برأس `Authorization: Bearer $CRON_SECRET`** الذي يرسله Vercel تلقائيًا عند ضبط `CRON_SECRET`.

## الاختبار
- `node scripts/audit.mjs` — فحص شامل ضد النسخة المنشورة.
- `node scripts/backup-test.mjs` — اختبار النسخ/الاستعادة.
