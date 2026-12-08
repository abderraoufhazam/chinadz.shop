import { Router } from 'express'
import { db, audit } from '../db.js'
import { requireAuth, requireRole } from '../auth.js'
import { uid, makeClientCode, saveImage, hashPassword } from '../util.js'

const router = Router()
router.use(requireAuth, requireRole('manager', 'staff'))

const isChinaOffice = (u) => u.branch !== 'algeria'

// ===== الزبائن =====
router.get('/clients', (req, res) => {
  const rows = db.prepare('SELECT * FROM clients WHERE office_id=? ORDER BY created_at DESC').all(req.user.office_id)
  res.json({ clients: rows })
})

router.post('/clients', (req, res) => {
  if (!isChinaOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  const { name, phone, national_id, wilaya, commune } = req.body
  if (!name) return res.status(400).json({ error: 'أدخل اسم ولقب الزبون' })
  const id = uid()
  let code = makeClientCode()
  while (db.prepare('SELECT * FROM clients WHERE office_id=? AND code=?').get(req.user.office_id, code)) code = makeClientCode()
  db.prepare('INSERT INTO clients (id, office_id, code, name, phone, national_id, wilaya, commune) VALUES (?,?,?,?,?,?,?,?)')
    .run(id, req.user.office_id, code, name, phone || null, national_id || null, wilaya || null, commune || null)
  audit(req.user, 'client.create', 'client', id, { code })
  res.json({ client: db.prepare('SELECT * FROM clients WHERE id=?').get(id) })
})

router.get('/clients/:code', (req, res) => {
  const c = db.prepare('SELECT * FROM clients WHERE office_id=? AND code=?').get(req.user.office_id, String(req.params.code).toUpperCase())
  if (!c) return res.status(404).json({ error: 'الزبون غير موجود' })
  res.json({ client: c })
})

router.delete('/clients/:id', (req, res) => {
  if (!isChinaOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  db.prepare('DELETE FROM clients WHERE id=? AND office_id=?').run(req.params.id, req.user.office_id)
  res.json({ ok: true })
})

// ===== المسافرون =====
router.get('/travelers', (req, res) => {
  const rows = db.prepare('SELECT * FROM travelers WHERE office_id=? ORDER BY created_at DESC').all(req.user.office_id)
  res.json({ travelers: rows })
})

router.post('/travelers', (req, res) => {
  if (!isChinaOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  const { name, phone_china, phone_algeria, passport, passport_photo, wilaya, commune, neighborhood, traveler_code } = req.body
  if (!name) return res.status(400).json({ error: 'أدخل اسم ولقب المسافر' })
  let traveler_user_id = null
  if (traveler_code) {
    const u = db.prepare("SELECT * FROM users WHERE member_code=? AND role='traveler'").get(String(traveler_code).toUpperCase())
    if (u) traveler_user_id = u.id
  }
  let photo = null
  if (passport_photo) { try { photo = saveImage(passport_photo) } catch {} }
  const id = uid()
  db.prepare('INSERT INTO travelers (id, office_id, name, phone_china, phone_algeria, passport, passport_photo, wilaya, commune, neighborhood, traveler_user_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, req.user.office_id, name, phone_china || null, phone_algeria || null, passport || null, photo, wilaya || null, commune || null, neighborhood || null, traveler_user_id)
  audit(req.user, 'traveler.create', 'traveler', id)
  res.json({ traveler: db.prepare('SELECT * FROM travelers WHERE id=?').get(id) })
})

router.delete('/travelers/:id', (req, res) => {
  if (!isChinaOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  db.prepare('DELETE FROM travelers WHERE id=? AND office_id=?').run(req.params.id, req.user.office_id)
  res.json({ ok: true })
})

// ===== المكتب الجزائري (يُنشئه مكتب الصين) =====
router.post('/algeria-office', async (req, res) => {
  if (!isChinaOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  const { name, password } = req.body
  if (!name || !password) return res.status(400).json({ error: 'أدخل اسم المكتب وكلمة السر' })
  if (String(password).length < 6) return res.status(400).json({ error: 'كلمة السر 6 أحرف على الأقل' })
  const existing = db.prepare('SELECT * FROM users WHERE username=?').get(String(name))
  if (existing) return res.status(409).json({ error: 'هذا الاسم مستخدم' })
  const hash = await hashPassword(String(password))
  const id = uid()
  db.prepare("INSERT INTO users (id, role, office_id, branch, name, username, password_hash, status) VALUES (?,?,?,?,?,?,?,?)")
    .run(id, 'staff', req.user.office_id, 'algeria', String(name), String(name), hash, 'pending')
  audit(req.user, 'algeria_office.create', 'user', id)
  res.json({ ok: true, message: 'تم إرسال الطلب — بانتظار موافقة الإدارة' })
})

router.get('/algeria-office', (req, res) => {
  const rows = db.prepare("SELECT * FROM users WHERE office_id=? AND branch='algeria' ORDER BY created_at DESC").all(req.user.office_id)
  res.json({ offices: rows.map((u) => ({ id: u.id, name: u.name, username: u.username, status: u.status, created_at: u.created_at })) })
})

export default router
