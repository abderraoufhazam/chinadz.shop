import { Router } from 'express'
import { db, audit } from '../db.js'
import { requireAuth, requireRole } from '../auth.js'
import { uid, round2 } from '../util.js'
import { subscriptionStatus, latestSubscription, addMonths, PLAN_LABELS, PAYMENT_METHODS, isChinaOffice } from '../subscription.js'

const router = Router()

// ===== إعدادات المنصة (الأسعار + التواصل) =====
async function getSettings() {
  let s = await db.prepare('SELECT * FROM app_settings WHERE id=1').get()
  if (!s) {
    await db.prepare('INSERT INTO app_settings (id, phone, whatsapp, email, price_3m, price_6m, price_12m) VALUES (1,?,?,?,?,?,?) ON CONFLICT (id) DO NOTHING')
      .run('0779204589', '0779204589', 'mepirf@gmail.com', 0, 0, 0)
    s = await db.prepare('SELECT * FROM app_settings WHERE id=1').get()
  }
  return s
}

router.get('/settings', async (req, res) => res.json({ settings: await getSettings() }))

router.put('/settings', requireAuth, requireRole('admin'), async (req, res) => {
  const b = req.body
  const s = await getSettings()
  const next = {
    phone: b.phone !== undefined ? String(b.phone) : s.phone,
    whatsapp: b.whatsapp !== undefined ? String(b.whatsapp) : s.whatsapp,
    email: b.email !== undefined ? String(b.email) : s.email,
    price_3m: b.price_3m !== undefined ? round2(b.price_3m) : s.price_3m,
    price_6m: b.price_6m !== undefined ? round2(b.price_6m) : s.price_6m,
    price_12m: b.price_12m !== undefined ? round2(b.price_12m) : s.price_12m
  }
  await db.prepare('UPDATE app_settings SET phone=?, whatsapp=?, email=?, price_3m=?, price_6m=?, price_12m=? WHERE id=1')
    .run(next.phone, next.whatsapp, next.email, next.price_3m, next.price_6m, next.price_12m)
  await audit(req.user, 'settings.update', 'app_settings', '1')
  res.json({ settings: await getSettings() })
})

// ===== للمكتب الصيني: حالتي + إشعاراتي =====
router.get('/mine', requireAuth, async (req, res) => {
  if (!isChinaOffice(req.user)) return res.status(403).json({ error: 'خاص بالمكتب الصيني' })
  const st = await subscriptionStatus(req.user.office_id)
  res.json({ subscription_status: st.status, subscription: st.subscription, days_left: st.days_left || 0 })
})

router.get('/notifications', requireAuth, async (req, res) => {
  if (!req.user.office_id) return res.json({ notifications: [], unread: 0 })
  const rows = await db.prepare('SELECT * FROM notifications WHERE office_id=? ORDER BY created_at DESC LIMIT 50').all(req.user.office_id)
  res.json({ notifications: rows, unread: rows.filter((n) => !n.read_at).length })
})

router.post('/notifications/:id/read', requireAuth, async (req, res) => {
  const n = await db.prepare('SELECT * FROM notifications WHERE id=? AND office_id=?').get(req.params.id, req.user.office_id)
  if (!n) return res.status(404).json({ error: 'غير موجود' })
  await db.prepare('UPDATE notifications SET read_at=now() WHERE id=?').run(n.id)
  res.json({ ok: true })
})

router.post('/notifications/read-all', requireAuth, async (req, res) => {
  await db.prepare('UPDATE notifications SET read_at=now() WHERE office_id=? AND read_at IS NULL').run(req.user.office_id)
  res.json({ ok: true })
})

// ===== الإدارة: الإحصاءات =====
router.get('/overview', requireAuth, requireRole('admin'), async (req, res) => {
  const offices = await db.prepare("SELECT o.id, u.name AS owner_name FROM offices o LEFT JOIN users u ON u.office_id=o.id AND u.role='manager' WHERE o.status='active'").all()
  const subs = await db.prepare("SELECT * FROM subscriptions WHERE status='active' ORDER BY end_date DESC").all()
  const latest = {}
  for (const s of subs) if (!latest[s.office_id] || new Date(s.end_date) > new Date(latest[s.office_id].end_date)) latest[s.office_id] = s
  let active = 0, expired = 0, never = 0, expiring7 = 0
  for (const o of offices) {
    const s = latest[o.id]
    if (!s) { never++; continue }
    const days = (new Date(s.end_date).getTime() - Date.now()) / 86400000
    if (days <= 0) expired++; else { active++; if (days <= 7) expiring7++ }
  }
  const allPaid = await db.prepare('SELECT COALESCE(SUM(amount_paid),0) AS t FROM subscriptions').get()
  res.json({
    total_offices: offices.length,
    subscribed: offices.length - never,
    active_subscriptions: active,
    expired_subscriptions: expired,
    never_subscribed: never,
    expiring_7d: expiring7,
    total_revenue: round2(allPaid.t)
  })
})

// ===== الإدارة: قائمة المكاتب =====
router.get('/offices', requireAuth, requireRole('admin'), async (req, res) => {
  const offices = await db.prepare("SELECT o.*, u.name AS owner_name, u.phone AS owner_phone, u.email AS owner_email FROM offices o LEFT JOIN users u ON u.office_id=o.id AND u.role='manager' WHERE o.status='active' ORDER BY o.created_at DESC").all()
  const out = []
  for (const o of offices) {
    const st = await subscriptionStatus(o.id)
    out.push({ ...o, sub_status: st.status, subscription: st.subscription, days_left: st.days_left ?? null })
  }
  res.json({ offices: out })
})

// ===== الإدارة: تفاصيل مكتب + سجل =====
router.get('/offices/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const o = await db.prepare("SELECT o.*, u.name AS owner_name, u.phone AS owner_phone, u.email AS owner_email FROM offices o LEFT JOIN users u ON u.office_id=o.id AND u.role='manager' WHERE o.id=?").get(req.params.id)
  if (!o) return res.status(404).json({ error: 'المكتب غير موجود' })
  const st = await subscriptionStatus(o.id)
  const history = await db.prepare('SELECT * FROM subscriptions WHERE office_id=? ORDER BY created_at DESC').all(o.id)
  res.json({ office: o, sub_status: st.status, subscription: st.subscription, days_left: st.days_left ?? null, history })
})

// ===== الإدارة: تفعيل/تجديد اشتراك =====
router.post('/offices/:id/activate', requireAuth, requireRole('admin'), async (req, res) => {
  const o = await db.prepare("SELECT * FROM offices WHERE id=? AND status='active'").get(req.params.id)
  if (!o) return res.status(404).json({ error: 'المكتب غير موجود' })
  const months = Number(req.body.months)
  if (![3, 6, 12].includes(months)) return res.status(400).json({ error: 'اختر المدة (3 أو 6 أو 12 شهرًا)' })
  const method = req.body.payment_method
  if (!PAYMENT_METHODS.includes(method)) return res.status(400).json({ error: 'اختر طريقة الدفع' })
  const amount = Number(req.body.amount_paid) || 0
  const currency = String(req.body.currency || 'DZD')
  const reference = req.body.reference ? String(req.body.reference) : null
  const price = req.body.price !== undefined ? round2(req.body.price) : null

  // تاريخ البداية: تكديس بلا تداخل (تجديد مبكر = يبدأ بعد نهاية الحالي)
  const latest = await latestSubscription(o.id)
  let startIso
  if (latest && new Date(latest.end_date).getTime() > Date.now()) {
    startIso = latest.end_date
  } else if (req.body.start_date) {
    startIso = new Date(req.body.start_date).toISOString()
  } else {
    startIso = new Date().toISOString()
  }
  const endIso = addMonths(startIso, months)

  const id = uid()
  await db.prepare(`INSERT INTO subscriptions (id, office_id, plan_months, plan_label, price, payment_method, amount_paid, currency, reference, paid_at, start_date, end_date, status, confirmed_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(id, o.id, months, PLAN_LABELS[months], price, method, round2(amount), currency, reference, new Date().toISOString(), startIso, endIso, 'active', req.user.id)
  await audit(req.user, 'subscription.activate', 'office', o.id, { months, method, amount, start: startIso, end: endIso })
  res.json({ subscription: await db.prepare('SELECT * FROM subscriptions WHERE id=?').get(id) })
})

// ===== الإدارة: إيقاف اشتراك =====
router.post('/subscriptions/:id/cancel', requireAuth, requireRole('admin'), async (req, res) => {
  const s = await db.prepare('SELECT * FROM subscriptions WHERE id=?').get(req.params.id)
  if (!s) return res.status(404).json({ error: 'الاشتراك غير موجود' })
  await db.prepare("UPDATE subscriptions SET status='cancelled', updated_at=now() WHERE id=?").run(s.id)
  await audit(req.user, 'subscription.cancel', 'subscription', s.id)
  res.json({ ok: true })
})

export default router
