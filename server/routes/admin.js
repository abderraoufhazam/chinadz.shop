import { Router } from 'express'
import { db, audit } from '../db.js'
import { requireAuth, requireRole } from '../auth.js'
import { makeSerialCode } from '../util.js'

const router = Router()
router.use(requireAuth, requireRole('admin'))

router.get('/overview', (req, res) => {
  const pending = db.prepare("SELECT COUNT(*) AS c FROM offices WHERE status='pending' AND subscription_code IS NULL").get().c
  const awaiting = db.prepare("SELECT COUNT(*) AS c FROM offices WHERE status='pending' AND subscription_code IS NOT NULL").get().c
  const active = db.prepare("SELECT COUNT(*) AS c FROM offices WHERE status='active'").get().c
  const travelers = db.prepare("SELECT COUNT(*) AS c FROM users WHERE role='traveler'").get().c
  const shipments = db.prepare('SELECT COUNT(*) AS c FROM shipments').get().c
  res.json({ pending, awaiting, active, travelers, shipments })
})

router.get('/offices', (req, res) => {
  const offices = db.prepare(
    `SELECT o.*, u.name AS manager_name, u.phone AS manager_phone
     FROM offices o LEFT JOIN users u ON u.office_id = o.id AND u.role = 'manager'
     ORDER BY (o.status='pending') DESC, o.created_at DESC`
  ).all()
  res.json({ offices })
})

router.post('/offices/:id/generate-code', (req, res) => {
  const o = db.prepare('SELECT * FROM offices WHERE id=?').get(req.params.id)
  if (!o) return res.status(404).json({ error: 'المكتب غير موجود' })
  const code = makeSerialCode()
  db.prepare('UPDATE offices SET subscription_code=? WHERE id=?').run(code, o.id)
  audit(req.user, 'office.generate_code', 'office', o.id)
  res.json({ office: db.prepare('SELECT * FROM offices WHERE id=?').get(o.id) })
})

router.post('/offices/:id/reject', (req, res) => {
  const o = db.prepare('SELECT * FROM offices WHERE id=?').get(req.params.id)
  if (!o) return res.status(404).json({ error: 'المكتب غير موجود' })
  db.prepare("UPDATE offices SET status='rejected' WHERE id=?").run(o.id)
  audit(req.user, 'office.reject', 'office', o.id)
  res.json({ office: db.prepare('SELECT * FROM offices WHERE id=?').get(o.id) })
})

router.get('/algeria-offices', (req, res) => {
  const rows = db.prepare(`SELECT u.*, o.name AS office_name FROM users u JOIN offices o ON o.id = u.office_id WHERE u.branch='algeria' AND u.status='pending' ORDER BY u.created_at DESC`).all()
  res.json({ offices: rows })
})

router.post('/algeria-offices/:id/approve', (req, res) => {
  db.prepare("UPDATE users SET status='active' WHERE id=? AND branch='algeria'").run(req.params.id)
  res.json({ ok: true })
})

router.post('/algeria-offices/:id/reject', (req, res) => {
  db.prepare("UPDATE users SET status='rejected' WHERE id=? AND branch='algeria'").run(req.params.id)
  res.json({ ok: true })
})

export default router
