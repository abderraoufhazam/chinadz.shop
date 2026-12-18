import { Router } from 'express'
import { db, audit } from '../db.js'
import { requireAuth, requireRole } from '../auth.js'
import { uid } from '../util.js'

const router = Router()

// ===== الملف الشخصي للمسافر + تقييمه =====
router.get('/profile', requireAuth, requireRole('traveler'), async (req, res) => {
  const r = await db.prepare('SELECT COUNT(*)::int c, ROUND(AVG(stars)::numeric, 1) AS avg FROM traveler_ratings WHERE traveler_user_id=?').get(req.user.id)
  const delivered = (await db.prepare("SELECT COUNT(*)::int c FROM allocations WHERE traveler_user_id=? AND status='delivered'").get(req.user.id)).c
  const total = (await db.prepare('SELECT COUNT(*)::int c FROM allocations WHERE traveler_user_id=?').get(req.user.id)).c
  res.json({ rating_avg: Number(r.avg || 0), rating_count: r.c, delivered, total })
})

// ===== إشعارات المسافر (لكل مستخدم) =====
router.get('/notifications', requireAuth, requireRole('traveler'), async (req, res) => {
  const rows = await db.prepare(`
    SELECT n.*, (nr.id IS NOT NULL) AS read
    FROM notifications n LEFT JOIN notification_reads nr ON nr.notification_id = n.id AND nr.user_id = ?
    WHERE n.user_id = ? ORDER BY n.created_at DESC LIMIT 50
  `).all(req.user.id, req.user.id)
  const unread = (await db.prepare(`
    SELECT COUNT(*)::int c FROM notifications n LEFT JOIN notification_reads nr ON nr.notification_id = n.id AND nr.user_id = ?
    WHERE n.user_id = ? AND nr.id IS NULL
  `).get(req.user.id, req.user.id)).c
  res.json({ notifications: rows, unread })
})

router.post('/notifications/:id/read', requireAuth, requireRole('traveler'), async (req, res) => {
  // التحقق أن الإشعار يخص هذا المسافر (يمنع تعليم إشعارات مستخدمين آخرين)
  const n = await db.prepare('SELECT id FROM notifications WHERE id=? AND user_id=?').get(req.params.id, req.user.id)
  if (!n) return res.status(404).json({ error: 'غير موجود' })
  await db.prepare('INSERT INTO notification_reads (id, notification_id, user_id) VALUES (?,?,?) ON CONFLICT (notification_id, user_id) DO NOTHING')
    .run(uid(), req.params.id, req.user.id)
  res.json({ ok: true })
})

router.post('/notifications/read-all', requireAuth, requireRole('traveler'), async (req, res) => {
  const unread = await db.prepare(`SELECT n.id FROM notifications n LEFT JOIN notification_reads nr ON nr.notification_id=n.id AND nr.user_id=? WHERE n.user_id=? AND nr.id IS NULL`).all(req.user.id, req.user.id)
  for (const n of unread) await db.prepare('INSERT INTO notification_reads (id, notification_id, user_id) VALUES (?,?,?) ON CONFLICT (notification_id, user_id) DO NOTHING').run(uid(), n.id, req.user.id)
  res.json({ ok: true, marked: unread.length })
})

// ===== تقييم مسافر (من مكتب الصين، بعد التسليم) =====
router.post('/rate', requireAuth, requireRole('manager', 'staff'), async (req, res) => {
  const { shipment_id, traveler_user_id, stars, comment } = req.body
  const s = await db.prepare('SELECT * FROM shipments WHERE id=? AND office_id=?').get(shipment_id, req.user.office_id)
  if (!s) return res.status(404).json({ error: 'الشحنة غير موجودة' })
  if (s.status !== 'delivered') return res.status(400).json({ error: 'لا يمكن التقييم قبل اكتمال التسليم' })
  const st = Math.min(5, Math.max(1, Number(stars) || 0))
  if (!traveler_user_id || st < 1) return res.status(400).json({ error: 'بيانات غير صحيحة' })
  // التحقق أن المسافر مرتبط فعلاً بهذه الشحنة ضمن مكتب التقييم
  const linkedShipment = s.traveler_user_id === traveler_user_id
  const linkedAlloc = linkedShipment ? true : !!(await db.prepare('SELECT 1 FROM allocations WHERE shipment_id=? AND office_id=? AND traveler_user_id=?').get(shipment_id, req.user.office_id, traveler_user_id))
  if (!linkedAlloc) return res.status(403).json({ error: 'لا يمكن تقييم مسافر غير مرتبط بهذه الشحنة في مكتبك' })
  const tv = await db.prepare("SELECT id FROM users WHERE id=? AND role='traveler'").get(traveler_user_id)
  if (!tv) return res.status(400).json({ error: 'المسافر غير موجود' })
  const dup = await db.prepare('SELECT * FROM traveler_ratings WHERE office_id=? AND shipment_id=? AND traveler_user_id=?').get(req.user.office_id, shipment_id, traveler_user_id)
  if (dup) return res.status(409).json({ error: 'تم تقييم هذا المسافر لهذه الشحنة مسبقًا' })
  await db.prepare('INSERT INTO traveler_ratings (id, office_id, traveler_user_id, shipment_id, stars, comment) VALUES (?,?,?,?,?,?)')
    .run(uid(), req.user.office_id, traveler_user_id, shipment_id, st, comment || null)
  await audit(req.user, 'traveler.rate', 'shipment', shipment_id, { stars: st })
  res.json({ ok: true })
})

export default router
