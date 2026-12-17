import { Router } from 'express'
import { db, audit } from '../db.js'
import { requireAuth, requireRole } from '../auth.js'
import { makeSerialCode } from '../util.js'

const router = Router()
router.use(requireAuth, requireRole('admin'))

router.get('/overview', async (req, res) => {
  const pending = (await db.prepare("SELECT COUNT(*)::int AS c FROM offices WHERE status='pending' AND subscription_code IS NULL").get()).c
  const awaiting = (await db.prepare("SELECT COUNT(*)::int AS c FROM offices WHERE status='pending' AND subscription_code IS NOT NULL").get()).c
  const active = (await db.prepare("SELECT COUNT(*)::int AS c FROM offices WHERE status='active'").get()).c
  const travelers = (await db.prepare("SELECT COUNT(*)::int AS c FROM users WHERE role='traveler'").get()).c
  const shipments = (await db.prepare('SELECT COUNT(*)::int AS c FROM shipments').get()).c
  res.json({ pending, awaiting, active, travelers, shipments })
})

router.get('/offices', async (req, res) => {
  const offices = await db.prepare(
    `SELECT o.*, u.name AS manager_name, u.phone AS manager_phone
     FROM offices o LEFT JOIN users u ON u.office_id = o.id AND u.role = 'manager'
     ORDER BY (o.status='pending') DESC, o.created_at DESC`
  ).all()
  res.json({ offices })
})

router.post('/offices/:id/generate-code', async (req, res) => {
  const o = await db.prepare('SELECT * FROM offices WHERE id=?').get(req.params.id)
  if (!o) return res.status(404).json({ error: 'المكتب غير موجود' })
  const code = makeSerialCode()
  await db.prepare('UPDATE offices SET subscription_code=? WHERE id=?').run(code, o.id)
  await audit(req.user, 'office.generate_code', 'office', o.id)
  res.json({ office: await db.prepare('SELECT * FROM offices WHERE id=?').get(o.id) })
})

router.post('/offices/:id/reject', async (req, res) => {
  const o = await db.prepare('SELECT * FROM offices WHERE id=?').get(req.params.id)
  if (!o) return res.status(404).json({ error: 'المكتب غير موجود' })
  await db.prepare("UPDATE offices SET status='rejected' WHERE id=?").run(o.id)
  await audit(req.user, 'office.reject', 'office', o.id)
  res.json({ office: await db.prepare('SELECT * FROM offices WHERE id=?').get(o.id) })
})

router.get('/algeria-offices', async (req, res) => {
  const rows = await db.prepare(`SELECT u.*, o.name AS office_name FROM users u JOIN offices o ON o.id = u.office_id WHERE u.branch='algeria' AND u.status='pending' ORDER BY u.created_at DESC`).all()
  res.json({ offices: rows })
})

router.post('/algeria-offices/:id/approve', async (req, res) => {
  await db.prepare("UPDATE users SET status='active' WHERE id=? AND branch='algeria'").run(req.params.id)
  res.json({ ok: true })
})

router.post('/algeria-offices/:id/reject', async (req, res) => {
  await db.prepare("UPDATE users SET status='rejected' WHERE id=? AND branch='algeria'").run(req.params.id)
  res.json({ ok: true })
})

router.get('/backup', async (req, res) => {
  // قائمة ديناميكية بكل جداول schema العام (لا تعتمد على قائمة ثابتة)
  const tableRows = await db.prepare("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename").all()
  const tables = tableRows.map((r) => r.tablename)
  const data = {}
  const counts = {}
  for (const t of tables) {
    const rows = await db.prepare(`SELECT * FROM "${t}"`).all()
    // منع تسريب كلمات السر المشفرة في النسخة الاحتياطية اليدوية (تُزال من users فقط)
    data[t] = rows.map((r) => {
      if (t === 'users' && r.password_hash !== undefined) { const { password_hash, ...rest } = r; return rest }
      return r
    })
    counts[t] = rows.length
  }
  await audit(req.user, 'admin.backup', 'system', null, counts)
  res.json({ app: 'ChinaDz', generated_at: new Date().toISOString(), tables: counts, data })
})

// ===== لوحة مالك المنصة =====
router.get('/platform-stats', async (req, res) => {
  const [offices, active, pending, rejected, shipments, clients, travelers, mostActive, expiring, expired, growth] = await Promise.all([
    db.prepare('SELECT COUNT(*)::int c FROM offices').get(),
    db.prepare("SELECT COUNT(*)::int c FROM offices WHERE status='active'").get(),
    db.prepare("SELECT COUNT(*)::int c FROM offices WHERE status='pending'").get(),
    db.prepare("SELECT COUNT(*)::int c FROM offices WHERE status='rejected'").get(),
    db.prepare('SELECT COUNT(*)::int c FROM shipments').get(),
    db.prepare('SELECT COUNT(*)::int c FROM clients').get(),
    db.prepare('SELECT COUNT(*)::int c FROM travelers').get(),
    db.prepare('SELECT o.id, o.name, o.status, COUNT(s.id)::int AS shipments FROM offices o LEFT JOIN shipments s ON s.office_id=o.id GROUP BY o.id ORDER BY shipments DESC LIMIT 10').all(),
    db.prepare("SELECT o.name, s.end_date FROM offices o JOIN subscriptions s ON s.office_id=o.id AND s.status='active' WHERE s.end_date BETWEEN now() AND now() + interval '30 days' ORDER BY s.end_date").all(),
    db.prepare("SELECT DISTINCT ON (o.id) o.name, s.end_date FROM offices o JOIN subscriptions s ON s.office_id=o.id AND s.status='active' WHERE s.end_date < now() ORDER BY o.id, s.end_date DESC").all(),
    db.prepare("SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS d, COUNT(*)::int AS c FROM offices GROUP BY 1 ORDER BY 1").all()
  ])
  res.json({ offices: offices.c, active: active.c, pending: pending.c, rejected: rejected.c, shipments: shipments.c, clients: clients.c, travelers: travelers.c, mostActive, expiring, expired, growth })
})

router.get('/platform/office/:id', async (req, res) => {
  const o = await db.prepare('SELECT * FROM offices WHERE id=?').get(req.params.id)
  if (!o) return res.status(404).json({ error: 'المكتب غير موجود' })
  const m = await db.prepare(`
    SELECT COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE status='delivered')::int AS delivered,
      COUNT(*) FILTER (WHERE status NOT IN ('delivered','seized','damaged','lost'))::int AS in_progress
    FROM shipments WHERE office_id=?
  `).get(o.id)
  const clients = (await db.prepare('SELECT COUNT(*)::int c FROM clients WHERE office_id=?').get(o.id)).c
  const travelers = (await db.prepare('SELECT COUNT(*)::int c FROM travelers WHERE office_id=?').get(o.id)).c
  res.json({ office: { id: o.id, name: o.name, status: o.status, created_at: o.created_at }, metrics: m, clients, travelers })
})

router.get('/platform/comparison', async (req, res) => {
  const rows = await db.prepare(`
    SELECT o.id, o.name, o.status,
      (SELECT COUNT(*)::int FROM shipments s WHERE s.office_id=o.id) AS shipments,
      (SELECT COUNT(*)::int FROM clients c WHERE c.office_id=o.id) AS clients,
      (SELECT COUNT(*)::int FROM travelers t WHERE t.office_id=o.id) AS travelers,
      (SELECT COUNT(*)::int FROM audit_log al WHERE al.office_id=o.id) AS activity,
      (SELECT COUNT(*)::int FROM shipments s WHERE s.office_id=o.id AND s.status='delivered') AS delivered,
      (SELECT ROUND(AVG(EXTRACT(EPOCH FROM (s.updated_at - s.created_at))/86400)::numeric, 1) FROM shipments s WHERE s.office_id=o.id AND s.status='delivered') AS avg_days
    FROM offices o ORDER BY shipments DESC
  `).all()
  const offices = rows.map((r) => ({ ...r, delivery_rate: r.shipments ? Math.round((r.delivered / r.shipments) * 100) : 0, avg_days: r.avg_days || 0 }))
  res.json({ offices })
})

export default router
