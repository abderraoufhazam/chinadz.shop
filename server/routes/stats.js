import { Router } from 'express'
import { db } from '../db.js'
import { requireAuth, requireRole } from '../auth.js'
import { requireActiveSubscription } from '../subscription.js'
import { isValidDateParam } from '../util.js'

const router = Router()
router.use(requireAuth, requireRole('manager', 'staff'), requireActiveSubscription)

// فلتر زمني موحّد
function rangeFilter(req) {
  const r = req.query.range || '30d'
  if (r === 'today') return { sql: " AND s.created_at >= date_trunc('day', now())", params: [] }
  if (r === '7d') return { sql: " AND s.created_at >= now() - interval '7 days'", params: [] }
  if (r === '30d') return { sql: " AND s.created_at >= now() - interval '30 days'", params: [] }
  if (r === '90d') return { sql: " AND s.created_at >= now() - interval '90 days'", params: [] }
  if (r === 'year') return { sql: " AND s.created_at >= date_trunc('year', now())", params: [] }
  if (r === 'custom') {
    const c = []; const p = []
    if (req.query.from) { c.push('s.created_at >= ?'); p.push(String(req.query.from)) }
    if (req.query.to) { c.push('s.created_at <= ?'); p.push(String(req.query.to)) }
    return { sql: c.length ? ' AND ' + c.join(' AND ') : '', params: p }
  }
  return { sql: '', params: [] }
}

// ===== لوحة إحصائيات المكتب =====
router.get('/office', async (req, res) => {
  if (req.query.range === 'custom' && (!isValidDateParam(req.query.from) || !isValidDateParam(req.query.to))) return res.status(400).json({ error: 'صيغة التاريخ غير صحيحة' })
  const oid = req.user.office_id
  const rf = rangeFilter(req)
  const where = `s.office_id = ?${rf.sql}`
  const params = [oid, ...rf.params]

  const m = await db.prepare(`
    SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE s.status='delivered')::int AS delivered,
      COUNT(*) FILTER (WHERE s.status IN ('at_algeria_airport','customs','en_route_office','arrived_office','delivered'))::int AS arrived,
      COUNT(*) FILTER (WHERE s.status IN ('assigned','at_china_airport','in_flight'))::int AS assigned,
      COUNT(*) FILTER (WHERE s.status IN ('received_china','ready'))::int AS in_processing,
      COUNT(*) FILTER (WHERE s.status NOT IN ('delivered','seized','damaged','lost') AND s.created_at < now() - interval '30 days')::int AS delayed
    FROM shipments s WHERE ${where}
  `).get(...params)

  const statusDist = await db.prepare(`
    SELECT
      COUNT(*) FILTER (WHERE s.status IN ('received_china','ready'))::int AS china,
      COUNT(*) FILTER (WHERE s.status IN ('assigned','at_china_airport','in_flight'))::int AS with_traveler,
      COUNT(*) FILTER (WHERE s.status IN ('at_algeria_airport','customs','en_route_office','arrived_office'))::int AS algeria,
      COUNT(*) FILTER (WHERE s.status='delivered')::int AS delivered,
      COUNT(*) FILTER (WHERE s.status IN ('seized','damaged','lost'))::int AS other
    FROM shipments s WHERE ${where}
  `).get(...params)

  const clients = (await db.prepare('SELECT COUNT(*)::int c FROM clients WHERE office_id=?').get(oid)).c
  const travelers = (await db.prepare('SELECT COUNT(*)::int c FROM travelers WHERE office_id=?').get(oid)).c
  const activeTravelers = (await db.prepare('SELECT COUNT(DISTINCT traveler_id)::int c FROM allocations WHERE office_id=?').get(oid)).c

  const rate = m.total ? Math.round((m.delivered / m.total) * 100) : 0
  const avgDays = (await db.prepare(`
    SELECT ROUND(AVG(EXTRACT(EPOCH FROM (COALESCE(ts.done_at, s.updated_at) - s.created_at))/86400)::numeric, 1) AS days
    FROM shipments s
    LEFT JOIN LATERAL (SELECT done_at FROM tracking_stages WHERE shipment_id=s.id AND stage='arrived_office' AND status='done' ORDER BY done_at DESC LIMIT 1) ts ON true
    WHERE s.office_id=? AND s.status='delivered'
  `).get(oid)).days

  // سلسلة زمنية (يومية/أسبوعية/شهرية حسب المدى)
  const gran = req.query.range === 'year' ? 'month' : req.query.range === '90d' ? 'week' : 'day'
  const trend = await db.prepare(`
    SELECT to_char(date_trunc('${gran}', s.created_at), 'YYYY-MM-DD') AS d, COUNT(*)::int AS c
    FROM shipments s WHERE ${where}
    GROUP BY 1 ORDER BY 1
  `).all(...params)

  res.json({ metrics: m, statusDist, clients, travelers, activeTravelers, rate, avgDays: avgDays || 0, trend })
})

// ===== أداء المسافرين =====
router.get('/travelers', async (req, res) => {
  const oid = req.user.office_id
  const rows = await db.prepare(`
    SELECT t.id, t.name,
      COUNT(a.id)::int AS total,
      COUNT(a.id) FILTER (WHERE s.status='delivered')::int AS delivered,
      COUNT(a.id) FILTER (WHERE s.status NOT IN ('delivered','seized','damaged','lost') AND s.created_at < now() - interval '30 days')::int AS delayed
    FROM travelers t
    LEFT JOIN allocations a ON a.traveler_id = t.id AND a.office_id = t.office_id
    LEFT JOIN shipments s ON s.id = a.shipment_id
    WHERE t.office_id = ?
    GROUP BY t.id, t.name
    ORDER BY delivered DESC, total DESC
  `).all(oid)
  const ranked = rows.map((r, i) => ({ ...r, success_rate: r.total ? Math.round((r.delivered / r.total) * 100) : 0, rank: i + 1 }))
  res.json({ travelers: ranked })
})

// ===== أداء الموظفين (من سجل العمليات) =====
router.get('/staff', async (req, res) => {
  if (req.query.range === 'custom' && (!isValidDateParam(req.query.from) || !isValidDateParam(req.query.to))) return res.status(400).json({ error: 'صيغة التاريخ غير صحيحة' })
  const oid = req.user.office_id
  const rf = rangeFilter(req).sql ? '' : '' // فلتر زمني على سجل العمليات
  let timeSql = ''
  let timeParams = []
  const r = req.query.range || '30d'
  if (r === 'today') timeSql = " AND al.created_at >= date_trunc('day', now())"
  else if (r === '7d') timeSql = " AND al.created_at >= now() - interval '7 days'"
  else if (r === '30d') timeSql = " AND al.created_at >= now() - interval '30 days'"
  else if (r === '90d') timeSql = " AND al.created_at >= now() - interval '90 days'"
  else if (r === 'year') timeSql = " AND al.created_at >= date_trunc('year', now())"
  else if (r === 'custom') {
    if (req.query.from) { timeSql += " AND al.created_at >= ?"; timeParams.push(String(req.query.from)) }
    if (req.query.to) { timeSql += " AND al.created_at <= ?"; timeParams.push(String(req.query.to)) }
  }
  const rows = await db.prepare(`
    SELECT u.id, u.name, u.role,
      COUNT(al.id)::int AS operations,
      COUNT(al.id) FILTER (WHERE al.action='shipment.create')::int AS shipments_registered,
      COUNT(al.id) FILTER (WHERE al.action='allocation.create')::int AS allocations,
      COUNT(al.id) FILTER (WHERE al.action IN ('shipment.deliver','shipment.deliver_goods','shipment.handover','shipment.confirm_arrival'))::int AS deliveries,
      COUNT(al.id) FILTER (WHERE al.action IN ('client.create','traveler.create'))::int AS records_created
    FROM users u
    LEFT JOIN audit_log al ON al.user_id = u.id AND al.office_id = ?
    WHERE u.office_id = ? AND u.role IN ('manager','staff')${timeSql}
    GROUP BY u.id, u.name, u.role
    ORDER BY operations DESC
  `).all(oid, oid, ...timeParams)
  res.json({ staff: rows })
})

export default router
