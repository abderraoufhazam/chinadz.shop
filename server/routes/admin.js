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

export default router
