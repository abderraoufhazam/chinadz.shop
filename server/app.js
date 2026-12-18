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

app.use('/api/auth', authRouter)
app.use('/api/admin', adminRouter)
app.use('/api/directory', directoryRouter)
app.use('/api/shipments', shipmentsRouter)
app.use('/api/tracking', trackingRouter)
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

const dist = path.join(__dirname, '..', 'public')
app.use(express.static(dist))
app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')))

export default app
