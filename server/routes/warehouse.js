import { Router } from 'express'
import { db, audit } from '../db.js'
import { requireAuth, requireRole } from '../auth.js'
import { requireActiveSubscription } from '../subscription.js'
import { uid } from '../util.js'

const router = Router()
router.use(requireAuth, requireRole('manager', 'staff'), requireActiveSubscription, (req, res, next) => {
  if (req.user.branch === 'algeria') return res.status(403).json({ error: 'المخزن خاص بمكتب الصين' })
  next()
})

// مخزن واحد لكل مكتب (UNIQUE office_id يفرض ذلك في قاعدة البيانات)
async function getWarehouse(officeId) {
  let w = await db.prepare('SELECT * FROM warehouses WHERE office_id=?').get(officeId)
  if (!w) {
    await db.prepare('INSERT INTO warehouses (id, office_id) VALUES (?,?) ON CONFLICT (office_id) DO NOTHING').run(uid(), officeId)
    w = await db.prepare('SELECT * FROM warehouses WHERE office_id=?').get(officeId)
  }
  return w
}

const locationOf = (s) => [s.warehouse_section, s.warehouse_shelf, s.warehouse_floor, s.warehouse_slot].filter(Boolean).join(' / ')
const inStockClause = "warehouse_in_at IS NOT NULL AND warehouse_out_at IS NULL"

// معلومات المخزن + عدد الشحنات
router.get('/', async (req, res) => {
  const w = await getWarehouse(req.user.office_id)
  const inStock = (await db.prepare(`SELECT COUNT(*)::int c FROM shipments WHERE office_id=? AND ${inStockClause}`).get(req.user.office_id)).c
  const unregistered = (await db.prepare('SELECT COUNT(*)::int c FROM warehouse_unregistered WHERE office_id=?').get(req.user.office_id)).c
  const inToday = (await db.prepare(`SELECT COUNT(*)::int c FROM shipments WHERE office_id=? AND warehouse_in_at >= date_trunc('day', now())`).get(req.user.office_id)).c
  const outToday = (await db.prepare(`SELECT COUNT(*)::int c FROM shipments WHERE office_id=? AND warehouse_out_at >= date_trunc('day', now())`).get(req.user.office_id)).c
  res.json({ warehouse: w, in_stock: inStock, unregistered, in_today: inToday, out_today: outToday })
})

// تعديل معلومات المخزن
router.put('/', async (req, res) => {
  const w = await getWarehouse(req.user.office_id)
  const name = req.body.name !== undefined ? String(req.body.name) : w.name
  const description = req.body.description !== undefined ? String(req.body.description) : w.description
  const alert_days = req.body.alert_days !== undefined ? Math.max(1, Number(req.body.alert_days) || 30) : w.alert_days
  await db.prepare('UPDATE warehouses SET name=?, description=?, alert_days=?, updated_at=now() WHERE id=?').run(name, description, alert_days, w.id)
  res.json({ warehouse: await getWarehouse(req.user.office_id) })
})

// قائمة المخزون (بحث + ترقيم)
router.get('/stock', async (req, res) => {
  const oid = req.user.office_id
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100)
  const page = Math.max(Number(req.query.page) || 1, 1)
  const offset = (page - 1) * limit
  const q = String(req.query.q || '').trim()
  const clauses = ['office_id = ?', inStockClause]
  const params = [oid]
  if (q) {
    clauses.push('(code ILIKE ? OR client_name ILIKE ? OR description ILIKE ? OR warehouse_section ILIKE ? OR warehouse_shelf ILIKE ? OR warehouse_floor ILIKE ? OR warehouse_slot ILIKE ? OR status ILIKE ?)')
    const like = `%${q}%`
    for (let i = 0; i < 8; i++) params.push(like)
  }
  const where = clauses.join(' AND ')
  const total = (await db.prepare(`SELECT COUNT(*)::int c FROM shipments WHERE ${where}`).get(...params)).c
  const rows = await db.prepare(`SELECT id, code, client_name, description, status, warehouse_section, warehouse_shelf, warehouse_floor, warehouse_slot, warehouse_in_at, warehouse_missing FROM shipments WHERE ${where} ORDER BY warehouse_in_at DESC, id DESC LIMIT ? OFFSET ?`).all(...params, limit, offset)
  res.json({ shipments: rows.map((r) => ({ ...r, location: locationOf(r) })), total, page, limit, pages: Math.ceil(total / limit) })
})

// إدخال شحنة إلى المخزن
router.post('/:id/in', async (req, res) => {
  const s = await db.prepare('SELECT * FROM shipments WHERE id=? AND office_id=?').get(req.params.id, req.user.office_id)
  if (!s) return res.status(404).json({ error: 'الشحنة غير موجودة' })
  await db.prepare('UPDATE shipments SET warehouse_section=?, warehouse_shelf=?, warehouse_floor=?, warehouse_slot=?, warehouse_in_at=now(), warehouse_out_at=NULL, warehouse_out_reason=NULL, warehouse_missing=false WHERE id=?')
    .run(req.body.section || null, req.body.shelf || null, req.body.floor || null, req.body.slot || null, s.id)
  await audit(req.user, 'warehouse.in', 'shipment', s.id)
  res.json({ ok: true })
})

// إخراج شحنة من المخزن (يمنع إخراج غير الموجودة)
router.post('/:id/out', async (req, res) => {
  const s = await db.prepare('SELECT * FROM shipments WHERE id=? AND office_id=?').get(req.params.id, req.user.office_id)
  if (!s) return res.status(404).json({ error: 'الشحنة غير موجودة' })
  if (!s.warehouse_in_at || s.warehouse_out_at) return res.status(400).json({ error: 'الشحنة غير موجودة في المخزن' })
  await db.prepare('UPDATE shipments SET warehouse_out_at=now(), warehouse_out_reason=?, warehouse_missing=false WHERE id=?').run(req.body.reason || null, s.id)
  await audit(req.user, 'warehouse.out', 'shipment', s.id, { reason: req.body.reason || null })
  res.json({ ok: true })
})

// تعديل موقع شحنة
router.post('/:id/location', async (req, res) => {
  const s = await db.prepare('SELECT * FROM shipments WHERE id=? AND office_id=?').get(req.params.id, req.user.office_id)
  if (!s) return res.status(404).json({ error: 'الشحنة غير موجودة' })
  await db.prepare('UPDATE shipments SET warehouse_section=?, warehouse_shelf=?, warehouse_floor=?, warehouse_slot=? WHERE id=?')
    .run(req.body.section || null, req.body.shelf || null, req.body.floor || null, req.body.slot || null, s.id)
  res.json({ ok: true })
})

// الشحنات الماكثة طويلًا
router.get('/aging', async (req, res) => {
  const w = await getWarehouse(req.user.office_id)
  const days = w.alert_days || 30
  const rows = await db.prepare(`SELECT id, code, client_name, description, warehouse_section, warehouse_shelf, warehouse_floor, warehouse_slot, warehouse_in_at FROM shipments WHERE office_id=? AND ${inStockClause} AND warehouse_in_at < now() - make_interval(days => ?) ORDER BY warehouse_in_at ASC`).all(req.user.office_id, days)
  res.json({ shipments: rows.map((r) => ({ ...r, location: locationOf(r) })), threshold_days: days })
})

// ===== الجرد =====
router.get('/count', async (req, res) => {
  const oid = req.user.office_id
  const stock = await db.prepare(`SELECT id, code, client_name, description, warehouse_section, warehouse_shelf, warehouse_floor, warehouse_slot, warehouse_missing FROM shipments WHERE office_id=? AND ${inStockClause} ORDER BY code`).all(oid)
  const unregistered = await db.prepare('SELECT * FROM warehouse_unregistered WHERE office_id=? ORDER BY created_at DESC').all(oid)
  const missing = stock.filter((s) => s.warehouse_missing).length
  const noLocation = stock.filter((s) => !locationOf(s)).length
  res.json({ stock: stock.map((r) => ({ ...r, location: locationOf(r) })), unregistered, discrepancy: { missing, no_location: noLocation } })
})

router.post('/:id/found', async (req, res) => {
  await db.prepare('UPDATE shipments SET warehouse_missing=false WHERE id=? AND office_id=?').run(req.params.id, req.user.office_id)
  res.json({ ok: true })
})
router.post('/:id/missing', async (req, res) => {
  await db.prepare('UPDATE shipments SET warehouse_missing=true WHERE id=? AND office_id=?').run(req.params.id, req.user.office_id)
  res.json({ ok: true })
})

// عناصر موجودة فعليًا وغير مسجّلة
router.post('/unregistered', async (req, res) => {
  if (!req.body.description) return res.status(400).json({ error: 'أدخل وصف العنصر' })
  await db.prepare('INSERT INTO warehouse_unregistered (id, office_id, description, note) VALUES (?,?,?,?)').run(uid(), req.user.office_id, String(req.body.description), req.body.note || null)
  res.json({ ok: true })
})
router.delete('/unregistered/:id', async (req, res) => {
  await db.prepare('DELETE FROM warehouse_unregistered WHERE id=? AND office_id=?').run(req.params.id, req.user.office_id)
  res.json({ ok: true })
})

// اعتماد التسوية: تطبيق المفقود → إخراج (لا تغيير تلقائي قبل الاعتماد)
router.post('/reconcile', async (req, res) => {
  const r = await db.prepare("UPDATE shipments SET warehouse_out_at=now(), warehouse_out_reason='مفقود في الجرد', warehouse_missing=false WHERE office_id=? AND warehouse_missing=true").run(req.user.office_id)
  await audit(req.user, 'warehouse.reconcile', 'warehouse', req.user.office_id, { changed: r.changes })
  res.json({ ok: true, changed: r.changes })
})

export default router
