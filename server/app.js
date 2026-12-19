import express from 'express'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { db } from './db.js'
import { requireAuth, isOfficeRole } from './auth.js'
import authRouter from './routes/auth.js'
import adminRouter from './routes/admin.js'
import directoryRouter from './routes/directory.js'
import shipmentsRouter from './routes/shipments.js'
import trackingRouter from './routes/tracking.js'
import subscriptionsRouter from './routes/subscriptions.js'
import cronRouter from './routes/cron.js'
import statsRouter from './routes/stats.js'
import warehouseRouter from './routes/warehouse.js'
import travelerRouter from './routes/traveler.js'
import brandingRouter from './routes/branding.js'
import publicRouter from './routes/public.js'
import { attachOfficeHost } from './office-host.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const app = express()
app.disable('x-powered-by')
// v4 — تأمين Cron (CRON_SECRET) + النسخ اليدوي الكامل

// غلاف موحّد لمعالجات async في Express 4: أي خطأ/رفض وعد يُمرَّر لمعالج الأخطاء بدل تعليق الطلب أو إسقاط العملية
const wrapAsync = (fn) => {
  if (typeof fn !== 'function') return fn
  return function (req, res, next) {
    try {
      const out = fn(req, res, next)
      if (out && typeof out.then === 'function') Promise.resolve(out).catch(next)
    } catch (e) { next(e) }
  }
}
function wrapRouter(router) {
  for (const layer of (router.stack || [])) {
    if (layer.route) {
      for (const l of layer.route.stack) l.handle = wrapAsync(l.handle)
    } else if (layer.handle && layer.handle.stack) {
      wrapRouter(layer.handle)
    }
  }
  return router
}

app.use(express.json({ limit: '15mb' }))

// رؤوس أمان عامة + سياسة أمان المحتوى (CSP)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'same-origin')
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
  res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains')
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https:",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'"
  ].join('; '))
  // استجابات API لا تُخزَّن مؤقتًا (بيانات جلسات/مكاتب) — المسارات العامة تضبط no-store أيضًا
  if (String(req.originalUrl || req.url || '').startsWith('/api/')) res.setHeader('Cache-Control', 'no-store')
  next()
})

app.use(attachOfficeHost)

// ===== حارس النطاقات الفرعية =====
// على نطاق مكتب فرعي: فقط التتبع العام وهوية المكتب (لا حسابات/إدارة/بيانات مكاتب أخرى)
// المكتب يُحدَّد من Host فقط — لا يُقبل office_id من المتصفح
app.use('/api', (req, res, next) => {
  const oh = req.officeHost || {}
  if (oh.kind === 'main') return next()
  if (!oh.office) return res.status(404).json({ error: 'هذا النطاق الفرعي غير مسجل', subdomain: oh.slug || null })
  const p = String(req.originalUrl || '').split('?')[0].replace(/^\/api/, '')
  const allowed = p === '/health' || p === '/public/office' || p === '/tracking' || p.startsWith('/tracking/')
  if (!allowed) {
    return res.status(403).json({
      error: 'هذا المسار غير متاح على النطاق الفرعي — استخدم الموقع الرئيسي www.chinadz.shop',
      main: 'https://www.chinadz.shop'
    })
  }
  next()
})

app.use('/api/auth', wrapRouter(authRouter))
app.use('/api/admin', wrapRouter(adminRouter))
app.use('/api/directory', wrapRouter(directoryRouter))
app.use('/api/shipments', wrapRouter(shipmentsRouter))
app.use('/api/tracking', wrapRouter(trackingRouter))
app.use('/api/public', wrapRouter(publicRouter))
app.use('/api/subscriptions', wrapRouter(subscriptionsRouter))
app.use('/api/cron', wrapRouter(cronRouter))
app.use('/api/stats', wrapRouter(statsRouter))
app.use('/api/warehouse', wrapRouter(warehouseRouter))
app.use('/api/traveler', wrapRouter(travelerRouter))
app.use('/api/branding', wrapRouter(brandingRouter))

// نبضة يومية: تمنع توقف قاعدة البيانات المجانية وتجعلها دافئة
app.get('/api/health', async (req, res) => {
  try {
    await db.prepare('SELECT 1 AS ok').get()
    res.json({ ok: true, t: new Date().toISOString() })
  } catch {
    res.status(503).json({ ok: false })
  }
})

// جلب صورة خاصة (مثل صورة الجواز) — للمصرّح له فقط (موظفو المكتب أو المسافر نفسه)
app.get('/api/photo/:key', requireAuth, wrapAsync(async (req, res) => {
  const key = String(req.params.key || '')
  if (!/^[a-f0-9-]+\.(png|jpg|webp|gif)$/i.test(key)) return res.status(400).json({ error: 'مفتاح غير صالح' })
  // التحقق من الملكية: الإدارة، أو موظفو نفس المكتب (مدير/موظف فقط)، أو المسافر صاحب الصورة
  const t = await db.prepare('SELECT office_id, traveler_user_id FROM travelers WHERE passport_photo=?').get(key)
  const s = t ? null : await db.prepare('SELECT office_id, traveler_user_id FROM shipments WHERE traveler_passport_photo=?').get(key)
  const owner = t || s
  if (!owner) return res.status(404).json({ error: 'غير موجود' })
  const allowed = req.user.role === 'admin'
    || (isOfficeRole(req.user) && req.user.office_id && owner.office_id === req.user.office_id)
    || (req.user.role === 'traveler' && owner.traveler_user_id === req.user.id)
  if (!allowed) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  const supabaseUrl = process.env.SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_KEY
  if (!supabaseUrl || !serviceKey) return res.status(404).json({ error: 'غير موجود' })
  try {
    const r = await fetch(`${supabaseUrl}/storage/v1/object/private/${key}`, { headers: { Authorization: `Bearer ${serviceKey}` } })
    if (!r.ok) return res.status(404).json({ error: 'غير موجود' })
    const ext = key.split('.').pop().toLowerCase()
    const type = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }[ext] || 'image/jpeg'
    res.setHeader('Content-Type', type)
    res.setHeader('Cache-Control', 'private, max-age=3600')
    res.send(Buffer.from(await r.arrayBuffer()))
  } catch {
    res.status(404).json({ error: 'غير موجود' })
  }
}))

app.use('/api', (req, res) => res.status(404).json({ error: 'المسار غير موجود' }))

// نطاق فرعي غير مسجل: صفحة عربية واضحة بدل عرض الموقع الرئيسي (على Vercel تعالجها الواجهة أيضًا)
function escHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}
function unknownSubdomainHtml(slug) {
  const safe = escHtml(slug || '')
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>نطاق فرعي غير مسجل — ChinaDz</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:1rem;font-family:Tajawal,"Segoe UI",Tahoma,Arial,sans-serif;background:radial-gradient(900px 450px at 85% -10%,rgba(255,255,255,.28),transparent 60%),linear-gradient(135deg,#1d4ed8,#60a5fa)}.wrap{max-width:480px;width:100%;text-align:center;color:#fff}.card{background:#fff;color:#0f172a;border-radius:18px;padding:2rem 1.4rem;box-shadow:0 20px 50px rgba(2,6,23,.25)}.ico{font-size:2.8rem;margin-bottom:.4rem}h1{font-size:1.3rem;margin:.4rem 0 1rem}.host{display:inline-block;direction:ltr;background:#f1f5f9;border:1px solid #e2e8f0;border-radius:10px;padding:.35rem .7rem;font-weight:700;margin-bottom:1rem}p{color:#475569;line-height:1.8;font-size:.92rem;margin:0 0 1.2rem}a.btn{display:inline-block;background:linear-gradient(135deg,#2563eb,#3b82f6);color:#fff;text-decoration:none;font-weight:700;padding:.7rem 1.2rem;border-radius:12px}.foot{margin-top:1rem;font-size:.8rem;opacity:.9}</style></head><body><div class="wrap"><div class="card"><div class="ico">🌐</div><h1>هذا النطاق الفرعي غير مسجل</h1><div class="host">${safe}.chinadz.shop</div><p>النطاق الفرعي غير مرتبط بأي مكتب على منصة ChinaDz.<br>إذا كنت تبحث عن شحنتك، استخدم الموقع الرئيسي.</p><a class="btn" href="https://www.chinadz.shop/track">تتبع شحنتك من الموقع الرئيسي</a></div><div class="foot">ChinaDz — منصة شحن السلع من الصين إلى الجزائر</div></div></body></html>`
}
app.use((req, res, next) => {
  const oh = req.officeHost || {}
  if (oh.kind !== 'main' && !oh.office && req.method === 'GET' && !String(req.originalUrl || '').startsWith('/api/')) {
    res.status(404).type('html').send(unknownSubdomainHtml(oh.slug))
    return
  }
  next()
})

const dist = path.join(__dirname, '..', 'public')
app.use(express.static(dist))
app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')))

// ===== معالج الأخطاء المركزي =====
// Express 4: أي خطأ يُمرَّر من wrapAsync أو next(err) يصل هنا؛ نُعيد JSON نظيفًا لمسارات API بلا كشف تفاصيل داخلية.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err)
  const isApi = String(req.originalUrl || req.url || '').startsWith('/api/')
  const status = Number(err?.status || err?.statusCode || err?.httpStatus) || 500
  if (status >= 500) {
    console.error('[api-error]', req.method, String(req.originalUrl || req.url || '').split('?')[0], err?.code || '', String(err?.message || '').slice(0, 200))
  }
  if (!isApi) return res.status(status).type('text/plain').send('حدث خطأ غير متوقع')
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'صيغة الطلب غير صحيحة' })
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'حجم الطلب كبير جدًا' })
  if (status === 400 || status === 409) return res.status(status).json({ error: err?.publicMessage || 'طلب غير صالح' })
  return res.status(status >= 400 && status < 500 ? status : 500).json({ error: 'حدث خطأ غير متوقع — حاول لاحقًا' })
})

export default app
