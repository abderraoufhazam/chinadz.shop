import express from 'express'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { db } from './db.js'
import { requireAuth } from './auth.js'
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
import evidenceRouter from './routes/evidence.js'
import signRouter from './routes/sign.js'
import { attachOfficeHost } from './office-host.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const app = express()
// v4 — تأمين Cron (CRON_SECRET) + النسخ اليدوي الكامل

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
  const allowed = p === '/health' || p === '/public/office' || p === '/tracking' || p.startsWith('/tracking/') || p === '/sign' || p.startsWith('/sign/')
  if (!allowed) {
    return res.status(403).json({
      error: 'هذا المسار غير متاح على النطاق الفرعي — استخدم الموقع الرئيسي www.chinadz.shop',
      main: 'https://www.chinadz.shop'
    })
  }
  next()
})

app.use('/api/auth', authRouter)
app.use('/api/admin', adminRouter)
app.use('/api/directory', directoryRouter)
app.use('/api/shipments', shipmentsRouter)
app.use('/api/tracking', trackingRouter)
app.use('/api/public', publicRouter)
app.use('/api/evidence', evidenceRouter)
app.use('/api/sign', signRouter)
app.use('/api/subscriptions', subscriptionsRouter)
app.use('/api/cron', cronRouter)
app.use('/api/stats', statsRouter)
app.use('/api/warehouse', warehouseRouter)
app.use('/api/traveler', travelerRouter)
app.use('/api/branding', brandingRouter)

// نبضة يومية: تمنع توقف قاعدة البيانات المجانية وتجعلها دافئة
app.get('/api/health', async (req, res) => {
  try {
    await db.prepare('SELECT 1 AS ok').get()
    res.json({ ok: true, t: new Date().toISOString() })
  } catch {
    res.json({ ok: false })
  }
})

// جلب صورة خاصة (مثل صورة الجواز) — للمصرّح له فقط (صاحب المكتب أو المسافر نفسه)
app.get('/api/photo/:key', requireAuth, async (req, res) => {
  const key = String(req.params.key || '')
  if (!/^[a-f0-9-]+\.(png|jpg|webp|gif)$/i.test(key)) return res.status(400).json({ error: 'مفتاح غير صالح' })
  // التحقق من الملكية: الصورة تخص مكتب المستخدم أو المسافر نفسه (أو الإدارة)
  const t = await db.prepare('SELECT office_id, traveler_user_id FROM travelers WHERE passport_photo=?').get(key)
  const s = t ? null : await db.prepare('SELECT office_id, traveler_user_id FROM shipments WHERE traveler_passport_photo=?').get(key)
  const owner = t || s
  if (!owner) return res.status(404).json({ error: 'غير موجود' })
  const allowed = req.user.role === 'admin'
    || (req.user.office_id && owner.office_id === req.user.office_id)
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
})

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

export default app
