import { Router } from 'express'
import { db, audit } from '../db.js'
import { requireAuth, requireRole } from '../auth.js'
import { requireActiveSubscription } from '../subscription.js'
import { uid, makeClientCode, saveImage, hashPassword, paging as pageParams } from '../util.js'
import { canEditBranding, cleanupUnusedBrandFile } from '../branding-util.js'
import { validateImage } from '../image-util.js'
import { invalidateSessions } from '../auth.js'

const router = Router()
router.use(requireAuth, requireRole('manager', 'staff'), requireActiveSubscription)

const isOffice = (u) => u.role === 'manager' || u.role === 'staff'
const isChinaOffice = (u) => u.branch !== 'algeria'

// ===== الزبائن =====
router.get('/clients', async (req, res) => {
  const { limit, page, offset } = pageParams(req)
  const q = String(req.query.q || '').trim()
  const clauses = ['c.office_id = ?']
  const params = [req.user.office_id]
  if (q) {
    clauses.push('(c.name ILIKE ? OR c.phone ILIKE ? OR c.code ILIKE ? OR c.national_id ILIKE ?)')
    const like = `%${q}%`
    params.push(like, like, like, like)
  }
  const where = clauses.join(' AND ')
  const orderBy = req.query.sort === 'name' ? 'c.name ASC NULLS LAST, c.id DESC' : req.query.sort === 'oldest' ? 'c.created_at ASC, c.id DESC' : 'c.created_at DESC, c.id DESC'
  const total = (await db.prepare(`SELECT COUNT(DISTINCT c.id)::int c FROM clients c LEFT JOIN shipments s ON s.client_id = c.id WHERE ${where}`).get(...params)).c
  const rows = await db.prepare(`
    SELECT c.*, COUNT(s.id)::int AS shipment_count
    FROM clients c LEFT JOIN shipments s ON s.client_id = c.id
    WHERE ${where}
    GROUP BY c.id
    ORDER BY ${orderBy}
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset)
  res.json({ clients: rows, total, page, limit, pages: Math.ceil(total / limit) })
})

router.post('/clients', async (req, res) => {
  if (!isChinaOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  const { name, phone, national_id, wilaya, commune } = req.body
  if (!name) return res.status(400).json({ error: 'أدخل اسم ولقب الزبون' })
  const id = uid()
  let code = makeClientCode()
  while (await db.prepare('SELECT * FROM clients WHERE office_id=? AND code=?').get(req.user.office_id, code)) code = makeClientCode()
  await db.prepare('INSERT INTO clients (id, office_id, code, name, phone, national_id, wilaya, commune) VALUES (?,?,?,?,?,?,?,?)')
    .run(id, req.user.office_id, code, name, phone || null, national_id || null, wilaya || null, commune || null)
  await audit(req.user, 'client.create', 'client', id, { code })
  res.json({ client: await db.prepare('SELECT * FROM clients WHERE id=?').get(id) })
})

router.get('/clients/:code', async (req, res) => {
  const c = await db.prepare('SELECT * FROM clients WHERE office_id=? AND code=?').get(req.user.office_id, String(req.params.code).toUpperCase())
  if (!c) return res.status(404).json({ error: 'الزبون غير موجود' })
  res.json({ client: c })
})

router.delete('/clients/:id', async (req, res) => {
  if (!isChinaOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  await db.prepare('DELETE FROM clients WHERE id=? AND office_id=?').run(req.params.id, req.user.office_id)
  res.json({ ok: true })
})

// ===== المسافرون =====
router.get('/travelers', async (req, res) => {
  const { limit, page, offset } = pageParams(req)
  const q = String(req.query.q || '').trim()
  const clauses = ['t.office_id = ?']
  const params = [req.user.office_id]
  if (q) {
    clauses.push('(t.name ILIKE ? OR t.phone_china ILIKE ? OR t.phone_algeria ILIKE ? OR t.passport ILIKE ?)')
    const like = `%${q}%`
    params.push(like, like, like, like)
  }
  const where = clauses.join(' AND ')
  const orderBy = req.query.sort === 'name' ? 't.name ASC NULLS LAST, t.id DESC' : req.query.sort === 'oldest' ? 't.created_at ASC, t.id DESC' : 't.created_at DESC, t.id DESC'
  const total = (await db.prepare(`SELECT COUNT(DISTINCT t.id)::int c FROM travelers t LEFT JOIN allocations a ON a.traveler_id = t.id WHERE ${where}`).get(...params)).c
  const rows = await db.prepare(`
    SELECT t.*, COUNT(a.id)::int AS allocation_count
    FROM travelers t LEFT JOIN allocations a ON a.traveler_id = t.id
    WHERE ${where}
    GROUP BY t.id
    ORDER BY ${orderBy}
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset)
  res.json({ travelers: rows, total, page, limit, pages: Math.ceil(total / limit) })
})

router.get('/traveler-lookup', async (req, res) => {
  if (!isChinaOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  const code = String(req.query.code || '').toUpperCase().trim()
  if (!code) return res.status(400).json({ error: 'أدخل كود المسافر' })
  const u = await db.prepare("SELECT * FROM users WHERE member_code=? AND role='traveler'").get(code)
  if (!u) return res.status(404).json({ error: 'لا يوجد مسافر بهذا الكود' })
  res.json({ traveler: { name: u.name, phone_china: u.phone_china, phone_algeria: u.phone_algeria, passport: u.passport, wilaya: u.wilaya, commune: u.commune, neighborhood: u.neighborhood, member_code: u.member_code } })
})

router.post('/travelers', async (req, res) => {
  if (!isChinaOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  let { name, phone_china, phone_algeria, passport, passport_photo, wilaya, commune, neighborhood, traveler_code } = req.body
  let traveler_user_id = null
  if (traveler_code) {
    const u = await db.prepare("SELECT * FROM users WHERE member_code=? AND role='traveler'").get(String(traveler_code).toUpperCase())
    if (!u) return res.status(404).json({ error: 'لا يوجد مسافر بهذا الكود — يجب أن يفتح حسابًا أولًا' })
    const dup = await db.prepare('SELECT * FROM travelers WHERE office_id=? AND traveler_user_id=?').get(req.user.office_id, u.id)
    if (dup) return res.status(409).json({ error: 'هذا المسافر مضاف مسبقًا في مكتبك' })
    traveler_user_id = u.id
    name = name || u.name
    phone_china = phone_china || u.phone_china
    phone_algeria = phone_algeria || u.phone_algeria
    passport = passport || u.passport
    wilaya = wilaya || u.wilaya
    commune = commune || u.commune
    neighborhood = neighborhood || u.neighborhood
  }
  if (!name) return res.status(400).json({ error: 'أدخل كود المسافر (TRV-) لإضافته' })
  let photo = null
  if (passport_photo) { try { photo = await saveImage(passport_photo, { private: true }) } catch {} }
  const id = uid()
  await db.prepare('INSERT INTO travelers (id, office_id, name, phone_china, phone_algeria, passport, passport_photo, wilaya, commune, neighborhood, traveler_user_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, req.user.office_id, name, phone_china || null, phone_algeria || null, passport || null, photo, wilaya || null, commune || null, neighborhood || null, traveler_user_id)
  await audit(req.user, 'traveler.create', 'traveler', id)
  res.json({ traveler: await db.prepare('SELECT * FROM travelers WHERE id=?').get(id) })
})

router.delete('/travelers/:id', async (req, res) => {
  if (!isChinaOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  await db.prepare('DELETE FROM travelers WHERE id=? AND office_id=?').run(req.params.id, req.user.office_id)
  res.json({ ok: true })
})

// ===== المكتب الجزائري (يُنشئه مكتب الصين) =====
router.post('/algeria-office', async (req, res) => {
  if (!isChinaOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  const { name, password } = req.body
  if (!name || !password) return res.status(400).json({ error: 'أدخل اسم المكتب وكلمة السر' })
  if (String(password).length < 6) return res.status(400).json({ error: 'كلمة السر 6 أحرف على الأقل' })
  const existing = await db.prepare('SELECT * FROM users WHERE username=?').get(String(name))
  if (existing) return res.status(409).json({ error: 'هذا الاسم مستخدم' })
  const hash = await hashPassword(String(password))
  const id = uid()
  await db.prepare("INSERT INTO users (id, role, office_id, branch, name, username, password_hash, status) VALUES (?,?,?,?,?,?,?,?)")
    .run(id, 'staff', req.user.office_id, 'algeria', String(name), String(name), hash, 'pending')
  await audit(req.user, 'algeria_office.create', 'user', id)
  res.json({ ok: true, message: 'تم إرسال الطلب — بانتظار موافقة الإدارة' })
})

router.get('/algeria-office', async (req, res) => {
  const rows = await db.prepare("SELECT * FROM users WHERE office_id=? AND branch='algeria' ORDER BY created_at DESC").all(req.user.office_id)
  res.json({ offices: rows.map((u) => ({ id: u.id, name: u.name, username: u.username, status: u.status, created_at: u.created_at })) })
})

// ===== تعديل/حذف المكتب الجزائري =====
router.put('/algeria-office/:id', async (req, res) => {
  if (!isChinaOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  const u = await db.prepare("SELECT * FROM users WHERE id=? AND office_id=? AND branch='algeria'").get(req.params.id, req.user.office_id)
  if (!u) return res.status(404).json({ error: 'المكتب غير موجود' })
  const { name, password } = req.body
  if (name && String(name) !== u.username) {
    const ex = await db.prepare('SELECT * FROM users WHERE username=?').get(String(name))
    if (ex && ex.id !== u.id) return res.status(409).json({ error: 'هذا الاسم مستخدم' })
    await db.prepare('UPDATE users SET name=?, username=? WHERE id=?').run(String(name), String(name), u.id)
  }
  if (password) {
    if (String(password).length < 6) return res.status(400).json({ error: 'كلمة السر 6 أحرف على الأقل' })
    const hash = await hashPassword(String(password))
    await db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hash, u.id)
    // إبطال جلسات الموظف القديمة فور تغيير المدير لكلمة سره
    await invalidateSessions(u.id)
  }
  await audit(req.user, 'algeria_office.update', 'user', u.id)
  res.json({ ok: true })
})

router.delete('/algeria-office/:id', async (req, res) => {
  if (!isChinaOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  await db.prepare("DELETE FROM users WHERE id=? AND office_id=? AND branch='algeria'").run(req.params.id, req.user.office_id)
  await audit(req.user, 'algeria_office.delete', 'user', req.params.id)
  res.json({ ok: true })
})

// ===== تعديل الزبون =====
router.put('/clients/:id', async (req, res) => {
  if (!isChinaOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  const { name, phone, national_id, wilaya, commune } = req.body
  if (!name) return res.status(400).json({ error: 'أدخل اسم ولقب الزبون' })
  const ex = await db.prepare('SELECT * FROM clients WHERE id=? AND office_id=?').get(req.params.id, req.user.office_id)
  if (!ex) return res.status(404).json({ error: 'الزبون غير موجود' })
  await db.prepare('UPDATE clients SET name=?, phone=?, national_id=?, wilaya=?, commune=? WHERE id=? AND office_id=?')
    .run(name, phone || null, national_id || null, wilaya || null, commune || null, req.params.id, req.user.office_id)
  res.json({ client: await db.prepare('SELECT * FROM clients WHERE id=?').get(req.params.id) })
})

// ===== تعديل المسافر =====
router.put('/travelers/:id', async (req, res) => {
  if (!isChinaOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  const { name, phone_china, phone_algeria, passport, passport_photo, wilaya, commune, neighborhood } = req.body
  if (!name) return res.status(400).json({ error: 'أدخل اسم ولقب المسافر' })
  const ex = await db.prepare('SELECT * FROM travelers WHERE id=? AND office_id=?').get(req.params.id, req.user.office_id)
  if (!ex) return res.status(404).json({ error: 'المسافر غير موجود' })
  let photo = null
  if (passport_photo) { try { photo = await saveImage(passport_photo, { private: true }) } catch {} }
  await db.prepare('UPDATE travelers SET name=?, phone_china=?, phone_algeria=?, passport=?, passport_photo=?, wilaya=?, commune=?, neighborhood=? WHERE id=? AND office_id=?')
    .run(name, phone_china || null, phone_algeria || null, passport || null, photo || ex.passport_photo, wilaya || null, commune || null, neighborhood || null, req.params.id, req.user.office_id)
  res.json({ traveler: await db.prepare('SELECT * FROM travelers WHERE id=?').get(req.params.id) })
})

router.put('/office-logo', async (req, res) => {
  // تعديل هوية المكتب: مدير المكتب الصيني فقط
  if (!canEditBranding(req.user)) return res.status(403).json({ error: 'تعديل الهوية التجارية متاح لمدير المكتب الصيني فقط' })
  const { logo } = req.body
  let saved = null
  if (logo) {
    // توحيد التحقق مع مسار الهوية: صور data URL فقط (بصمة/نوع/حجم)، بلا روابط خارجية
    const chk = validateImage(String(logo), 2 * 1024 * 1024, 'الشعار')
    if (chk.error) return res.status(400).json({ error: chk.error })
    saved = await saveImage(String(logo), { prefix: `branding/${req.user.office_id}` })
    if (!saved) return res.status(500).json({ error: 'تعذر رفع الشعار — حاول مجددًا' })
  }
  const old = await db.prepare('SELECT logo FROM offices WHERE id=?').get(req.user.office_id)
  await db.prepare('UPDATE offices SET logo=? WHERE id=?').run(saved, req.user.office_id)
  await audit(req.user, 'office.logo', 'office', req.user.office_id)
  // بعد نجاح التحديث فقط: احذف الشعار القديم إن لم يعد مستخدمًا
  if (old && old.logo && old.logo !== saved) await cleanupUnusedBrandFile(old.logo)
  res.json({ ok: true, logo: saved })
})

router.put('/office-name', async (req, res) => {
  if (!canEditBranding(req.user)) return res.status(403).json({ error: 'تعديل الهوية التجارية متاح لمدير المكتب الصيني فقط' })
  const name = String(req.body.name || '').trim()
  if (!name) return res.status(400).json({ error: 'أدخل اسم المكتب' })
  const ex = await db.prepare('SELECT * FROM offices WHERE name=?').get(name)
  if (ex && ex.id !== req.user.office_id) return res.status(409).json({ error: 'هذا الاسم مستخدم' })
  await db.prepare('UPDATE offices SET name=? WHERE id=?').run(name, req.user.office_id)
  await audit(req.user, 'office.rename', 'office', req.user.office_id)
  res.json({ ok: true, name })
})

export default router
