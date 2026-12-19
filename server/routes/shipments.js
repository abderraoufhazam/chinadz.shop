import { Router } from 'express'
import { db, audit, withTx } from '../db.js'
import { requireAuth } from '../auth.js'
import { requireActiveSubscription } from '../subscription.js'
import { makeCode, round2, saveImage, uid, simpleStatusLabel, STAGE_ORDER, STAGE_LABELS, deletePrivateObject } from '../util.js'

const router = Router()
router.use(requireAuth, requireActiveSubscription)

const ALLOWED_STATUSES = ['received_china', 'assigned', 'in_transit', 'arrived', 'delivered', 'seized', 'damaged', 'lost']

const isOffice = (u) => u.role === 'manager' || u.role === 'staff'
const isChinaOffice = (u) => isOffice(u) && u.branch !== 'algeria'

export async function stagesOf(shipmentId) {
  const rows = await db.prepare('SELECT * FROM tracking_stages WHERE shipment_id=?').all(shipmentId)
  const map = Object.fromEntries(rows.map((r) => [r.stage, r]))
  return STAGE_ORDER.map((stage) => {
    const r = map[stage]
    return {
      stage,
      label: STAGE_LABELS[stage],
      status: r ? r.status : 'pending',
      photo: r ? r.photo : null,
      airport_difficulty: r ? r.airport_difficulty : null,
      done_at: r ? r.done_at : null
    }
  })
}

async function initStages(shipmentId) {
  for (const stage of STAGE_ORDER) {
    const isFirst = stage === 'china_office'
    await db.prepare('INSERT INTO tracking_stages (shipment_id, stage, status, done_at) VALUES (?,?,?,?) ON CONFLICT (shipment_id, stage) DO NOTHING')
      .run(shipmentId, stage, isFirst ? 'done' : 'pending', isFirst ? new Date().toISOString() : null)
  }
}

export async function stagesOfAllocation(allocationId) {
  const rows = await db.prepare('SELECT * FROM allocation_stages WHERE allocation_id=?').all(allocationId)
  const map = Object.fromEntries(rows.map((r) => [r.stage, r]))
  return STAGE_ORDER.map((stage) => {
    const r = map[stage]
    return {
      stage,
      label: STAGE_LABELS[stage],
      status: r ? r.status : 'pending',
      photo: r ? r.photo : null,
      airport_difficulty: r ? r.airport_difficulty : null,
      done_at: r ? r.done_at : null
    }
  })
}

async function initAllocationStages(allocationId) {
  for (const stage of STAGE_ORDER) {
    await db.prepare('INSERT INTO allocation_stages (allocation_id, stage, status) VALUES (?,?,?) ON CONFLICT (allocation_id, stage) DO NOTHING')
      .run(allocationId, stage, 'pending')
  }
}

async function allocationsOf(shipmentId) {
  const rows = await db.prepare('SELECT * FROM allocations WHERE shipment_id=? ORDER BY created_at ASC').all(shipmentId)
  const out = []
  for (const a of rows) {
    const piece_price = a.mode === 'per_piece' ? (Number(a.rate) || 0) : round2((Number(a.rate) || 0) * (Number(a.weight_per_piece) || 0))
    out.push({ ...a, piece_price, status_label: simpleStatusLabel(a.status), stages: await stagesOfAllocation(a.id) })
  }
  return out
}

function buildShipment(user, s, stages, allocations) {
  const office = isOffice(user)
  const base = {
    id: s.id,
    code: s.code,
    description: s.description,
    weight_kg: s.weight_kg,
    pieces: s.pieces,
    weight_per_piece: s.weight_per_piece,
    city_china: s.city_china,
    city_algeria: s.city_algeria,
    status: s.status,
    status_label: simpleStatusLabel(s.status),
    stages,
    created_at: s.created_at
  }
  if (office) {
    return {
      ...base,
      client_name: s.client_name,
      client_phone: s.client_phone,
      client_code: s.client_code,
      client_mode: s.client_mode,
      client_rate: s.client_rate,
      original_rate: s.original_rate,
      client_total: s.client_total,
      client_total_final: s.client_total_final,
      extra_fees: JSON.parse(s.extra_fees || '[]'),
      photos: JSON.parse(s.photos || '[]'),
      expected_arrival: s.expected_arrival,
      traveler_name: s.traveler_name,
      traveler_code: s.traveler_code,
      traveler_phone_china: s.traveler_phone_china,
      traveler_phone_algeria: s.traveler_phone_algeria,
      traveler_passport: s.traveler_passport,
      traveler_passport_photo: s.traveler_passport_photo,
      traveler_wilaya: s.traveler_wilaya,
      traveler_commune: s.traveler_commune,
      traveler_neighborhood: s.traveler_neighborhood,
      traveler_departure_date: s.traveler_departure_date,
      traveler_mode: s.traveler_mode,
      traveler_rate: s.traveler_rate,
      traveler_total: s.traveler_total,
      damaged_pieces: s.damaged_pieces,
      damage_total: s.damage_total,
      algeria_office_user_id: s.algeria_office_user_id,
      allocations,
      paid_traveler: !!s.paid_traveler,
      paid_client: !!s.paid_client
    }
  }
  return {
    ...base,
    allocations,
    traveler_code: s.traveler_code,
    traveler_name: s.traveler_name,
    traveler_mode: s.traveler_mode,
    traveler_rate: s.traveler_rate,
    traveler_total: s.traveler_total,
    traveler_departure_date: s.traveler_departure_date,
    traveler_phone_china: s.traveler_phone_china,
    traveler_phone_algeria: s.traveler_phone_algeria,
    paid_traveler: !!s.paid_traveler
  }
}

async function shipmentFor(user, s) {
  const office = isOffice(user)
  const stages = await stagesOf(s.id)
  const allAlloc = await allocationsOf(s.id)
  const allocations = office ? allAlloc : allAlloc.filter((a) => a.traveler_user_id === user.id)
  return buildShipment(user, s, stages, allocations)
}

// جلب دفعة واحدة لكل السلع (يحل مشكلة N+1): 3 استعلامات بدل 2N+M
async function shipmentsWithData(user, rows) {
  const office = isOffice(user)
  if (!rows.length) return []
  const ids = rows.map((s) => s.id)
  const [tsRows, allocRows] = await Promise.all([
    db.prepare('SELECT * FROM tracking_stages WHERE shipment_id = ANY(?)').all(ids),
    db.prepare('SELECT * FROM allocations WHERE shipment_id = ANY(?) ORDER BY created_at ASC').all(ids)
  ])
  const allocIds = allocRows.map((a) => a.id)
  const astageRows = allocIds.length
    ? await db.prepare('SELECT * FROM allocation_stages WHERE allocation_id = ANY(?)').all(allocIds)
    : []

  const tsBy = new Map()
  for (const r of tsRows) { if (!tsBy.has(r.shipment_id)) tsBy.set(r.shipment_id, []); tsBy.get(r.shipment_id).push(r) }
  const allocBy = new Map()
  for (const r of allocRows) { if (!allocBy.has(r.shipment_id)) allocBy.set(r.shipment_id, []); allocBy.get(r.shipment_id).push(r) }
  const astageBy = new Map()
  for (const r of astageRows) { if (!astageBy.has(r.allocation_id)) astageBy.set(r.allocation_id, []); astageBy.get(r.allocation_id).push(r) }

  const stagesFrom = (rs) => {
    const map = Object.fromEntries((rs || []).map((r) => [r.stage, r]))
    return STAGE_ORDER.map((stage) => {
      const r = map[stage]
      return { stage, label: STAGE_LABELS[stage], status: r ? r.status : 'pending', photo: r ? r.photo : null, airport_difficulty: r ? r.airport_difficulty : null, done_at: r ? r.done_at : null }
    })
  }
  const allocFrom = (a) => {
    const piece_price = a.mode === 'per_piece' ? (Number(a.rate) || 0) : round2((Number(a.rate) || 0) * (Number(a.weight_per_piece) || 0))
    return { ...a, piece_price, status_label: simpleStatusLabel(a.status), stages: stagesFrom(astageBy.get(a.id) || []) }
  }

  return rows.map((s) => {
    const allAlloc = (allocBy.get(s.id) || []).map(allocFrom)
    const allocations = office ? allAlloc : allAlloc.filter((a) => a.traveler_user_id === user.id)
    return buildShipment(user, s, stagesFrom(tsBy.get(s.id) || []), allocations)
  })
}

const getOfficeShipment = async (req, res) => {
  const s = await db.prepare('SELECT * FROM shipments WHERE id=? AND office_id=?').get(req.params.id, req.user.office_id)
  if (!s) { res.status(404).json({ error: 'الشحنة غير موجودة' }); return null }
  return s
}

// ===== أدوات البحث والفرز والترقيم =====
const SORTS = {
  newest: 's.created_at DESC, s.id DESC',
  oldest: 's.created_at ASC, s.id ASC',
  client_name: 's.client_name ASC NULLS LAST, s.id DESC',
  traveler_name: 's.traveler_name ASC NULLS LAST, s.id DESC',
  status: 's.status ASC, s.id DESC',
  updated: 's.updated_at DESC, s.id DESC'
}

function searchClauses(req) {
  const clauses = []
  const params = []
  const q = String(req.query.q || '').trim()
  if (q) {
    const like = `%${q}%`
    const cols = ['s.code', 's.client_name', 's.client_phone', 's.client_code', 's.traveler_name', 's.traveler_phone', 's.traveler_phone_china', 's.traveler_phone_algeria', 's.description', 's.city_algeria']
    clauses.push('(' + cols.map(c => `${c} ILIKE ?`).join(' OR ') + ')')
    for (let i = 0; i < cols.length; i++) params.push(like)
  }
  if (req.query.client_id) { clauses.push('s.client_id = ?'); params.push(req.query.client_id) }
  if (req.query.traveler_id) { clauses.push('s.traveler_id = ?'); params.push(req.query.traveler_id) }
  if (req.query.date_from) { clauses.push('s.created_at >= ?'); params.push(req.query.date_from) }
  if (req.query.date_to) { clauses.push('s.created_at <= ?'); params.push(req.query.date_to) }
  if (req.query.paid_client !== undefined) { clauses.push('s.paid_client = ?'); params.push(req.query.paid_client === '1' ? 1 : 0) }
  return { sql: clauses.length ? ' AND ' + clauses.join(' AND ') : '', params }
}

function paging(req) {
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100)
  const page = Math.max(Number(req.query.page) || 1, 1)
  return { limit, page, offset: (page - 1) * limit }
}
const sortSql = (req) => SORTS[req.query.sort] || SORTS.newest

router.get('/', async (req, res) => {
  const { limit, page, offset } = paging(req)
  const sc = searchClauses(req)
  const orderBy = sortSql(req)

  if (req.user.role === 'traveler') {
    const where = `(s.traveler_user_id = ? OR EXISTS (SELECT 1 FROM allocations a WHERE a.shipment_id = s.id AND a.traveler_user_id = ?))${sc.sql}`
    const total = (await db.prepare(`SELECT COUNT(*)::int c FROM shipments s WHERE ${where}`).get(req.user.id, req.user.id, ...sc.params)).c
    const rows = await db.prepare(`SELECT s.* FROM shipments s WHERE ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`).all(req.user.id, req.user.id, ...sc.params, limit, offset)
    return res.json({ shipments: await shipmentsWithData(req.user, rows), total, page, limit, pages: Math.ceil(total / limit) })
  }

  if (isOffice(req.user)) {
    if (req.user.branch === 'algeria') {
      const where = `(s.algeria_office_user_id = ?
        OR EXISTS (SELECT 1 FROM allocations a WHERE a.shipment_id = s.id AND a.algeria_office_user_id = ?)
        OR (s.algeria_office_user_id IS NULL AND NOT EXISTS (SELECT 1 FROM allocations a2 WHERE a2.shipment_id = s.id AND a2.algeria_office_user_id IS NOT NULL)))${sc.sql}`
      const total = (await db.prepare(`SELECT COUNT(*)::int c FROM shipments s WHERE s.office_id=? AND ${where}`).get(req.user.office_id, req.user.id, req.user.id, ...sc.params)).c
      const rows = await db.prepare(`SELECT s.* FROM shipments s WHERE s.office_id=? AND ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`).all(req.user.office_id, req.user.id, req.user.id, ...sc.params, limit, offset)
      return res.json({ shipments: await shipmentsWithData(req.user, rows), total, page, limit, pages: Math.ceil(total / limit) })
    }
    const statusClause = req.query.status ? ' AND s.status = ?' : ''
    const statusParams = req.query.status ? [req.query.status] : []
    const where = `s.office_id = ?${sc.sql}${statusClause}`
    const total = (await db.prepare(`SELECT COUNT(*)::int c FROM shipments s WHERE ${where}`).get(req.user.office_id, ...sc.params, ...statusParams)).c
    const rows = await db.prepare(`SELECT s.* FROM shipments s WHERE ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`).all(req.user.office_id, ...sc.params, ...statusParams, limit, offset)
    // عدادات الحالات الإجمالية (على كل السجلات المطابقة، دون فلتر الحالة) — استعلام مجمّع واحد
    const counts = (await db.prepare(`
      SELECT
        COUNT(*)::int AS all,
        COUNT(*) FILTER (WHERE s.status='delivered')::int AS done,
        COUNT(*) FILTER (WHERE s.status<>'delivered' AND EXISTS (SELECT 1 FROM allocations a WHERE a.shipment_id=s.id))::int AS transit,
        COUNT(*) FILTER (WHERE s.status<>'delivered' AND NOT EXISTS (SELECT 1 FROM allocations a WHERE a.shipment_id=s.id))::int AS office
      FROM shipments s WHERE s.office_id = ?${sc.sql}
    `).get(req.user.office_id, ...sc.params))
    return res.json({ shipments: await shipmentsWithData(req.user, rows), total, page, limit, pages: Math.ceil(total / limit), counts })
  }
  res.status(403).json({ error: 'لا تملك الصلاحية' })
})

router.post('/', async (req, res) => {
  if (!isChinaOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  const b = req.body
  let client_name = b.client_name || null
  let client_phone = b.client_phone || null
  let client_code = null
  if (b.client_code) {
    const c = await db.prepare('SELECT * FROM clients WHERE office_id=? AND code=?').get(req.user.office_id, String(b.client_code).toUpperCase())
    if (!c) return res.status(400).json({ error: 'كود الزبون غير موجود' })
    client_code = c.code
    client_name = c.name
    client_phone = c.phone
  }
  if (!b.description && !client_name) return res.status(400).json({ error: 'أدخل اسم السلعة أو كود الزبون' })
  const pieces = b.pieces ? Number(b.pieces) : null
  const weight_per_piece = b.weight_per_piece ? Number(b.weight_per_piece) : null
  let weight_kg = b.weight_kg ? Number(b.weight_kg) : null
  if (!weight_kg && pieces && weight_per_piece) weight_kg = round2(pieces * weight_per_piece)
  const client_mode = b.client_mode === 'per_piece' ? 'per_piece' : 'per_kg'
  const client_rate = Number(b.client_rate) || 0
  const original_rate = b.original_rate ? Number(b.original_rate) : null
  let client_total = 0
  if (client_mode === 'per_kg' && weight_kg) client_total = weight_kg * client_rate
  else if (client_mode === 'per_piece' && pieces) client_total = pieces * client_rate
  const extra_fees = Array.isArray(b.extra_fees) ? b.extra_fees.filter((f) => f && f.label) : []
  const fees = extra_fees.reduce((s, f) => s + (Number(f.amount) || 0), 0)
  const final = round2(client_total + fees)
  const id = uid()
  const code = makeCode()
  const photos = (await Promise.all((Array.isArray(b.photos) ? b.photos : []).map(async (p) => { try { return await saveImage(p) } catch { return null } }))).filter(Boolean)
  await db.prepare(
    `INSERT INTO shipments (id, code, office_id, client_id, client_code, client_name, client_phone, description, city_china, city_algeria, client_mode, client_rate, original_rate, weight_kg, pieces, weight_per_piece, client_total, extra_fees, client_total_final, photos, expected_arrival, created_by, warehouse_in_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, now())`
  ).run(
    id, code, req.user.office_id, null, client_code, client_name, client_phone, b.description || null,
    b.city_china || null, b.city_algeria || null, client_mode, client_rate, original_rate, weight_kg, pieces, weight_per_piece,
    round2(client_total), JSON.stringify(extra_fees), final, JSON.stringify(photos), b.expected_arrival || null, req.user.id
  )
  await initStages(id)
  await audit(req.user, 'shipment.create', 'shipment', id, { code })
  res.json({ shipment: await shipmentFor(req.user, await db.prepare('SELECT * FROM shipments WHERE id=?').get(id)) })
})

router.put('/:id', async (req, res) => {
  if (!isChinaOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  const s = await getOfficeShipment(req, res)
  if (!s) return
  const b = req.body
  const client_mode = b.client_mode || s.client_mode
  const client_rate = b.client_rate !== undefined ? Number(b.client_rate) : s.client_rate
  const weight_kg = b.weight_kg !== undefined ? (b.weight_kg ? Number(b.weight_kg) : null) : s.weight_kg
  const pieces = b.pieces !== undefined ? (b.pieces ? Number(b.pieces) : null) : s.pieces
  let client_total = 0
  if (client_mode === 'per_kg' && weight_kg) client_total = weight_kg * client_rate
  else if (client_mode === 'per_piece' && pieces) client_total = pieces * client_rate
  const extra_fees = Array.isArray(b.extra_fees) ? b.extra_fees : JSON.parse(s.extra_fees || '[]')
  const fees = extra_fees.reduce((sum, f) => sum + (Number(f.amount) || 0), 0)
  const final = round2(client_total + fees)
  const original_rate = b.original_rate !== undefined ? (b.original_rate ? Number(b.original_rate) : null) : s.original_rate
  await db.prepare(
    `UPDATE shipments SET client_name=?, client_phone=?, description=?, city_china=?, city_algeria=?, client_mode=?, client_rate=?, original_rate=?, weight_kg=?, pieces=?, client_total=?, extra_fees=?, client_total_final=?, expected_arrival=?, updated_at=now() WHERE id=?`
  ).run(
    b.client_name ?? s.client_name, b.client_phone ?? s.client_phone, b.description ?? s.description,
    b.city_china ?? s.city_china, b.city_algeria ?? s.city_algeria, client_mode, client_rate, original_rate,
    weight_kg, pieces, round2(client_total), JSON.stringify(extra_fees), final,
    b.expected_arrival ?? s.expected_arrival, s.id
  )
  res.json({ shipment: await shipmentFor(req.user, await db.prepare('SELECT * FROM shipments WHERE id=?').get(s.id)) })
})

router.post('/claim', async (req, res) => {
  if (req.user.role !== 'traveler') return res.status(403).json({ error: 'خاص بالمسافرين' })
  const code = String(req.body.traveler_code || '').toUpperCase().trim()
  if (!code) return res.status(400).json({ error: 'أدخل الكود' })
  if (code.startsWith('TR-')) {
    const a = await db.prepare('SELECT * FROM allocations WHERE code=?').get(code)
    if (!a) return res.status(404).json({ error: 'لا توجد حصة بهذا الكود' })
    if (a.traveler_user_id && a.traveler_user_id !== req.user.id) return res.status(409).json({ error: 'هذه الحصة مرتبطة بمسافر آخر' })
    await db.prepare('UPDATE allocations SET traveler_user_id=?, updated_at=now() WHERE id=?').run(req.user.id, a.id)
    await audit(req.user, 'allocation.claim', 'allocation', a.id)
    return res.json({ ok: true, allocation: await db.prepare('SELECT * FROM allocations WHERE id=?').get(a.id) })
  }
  const s = await db.prepare('SELECT * FROM shipments WHERE traveler_code=?').get(code)
  if (!s) return res.status(404).json({ error: 'كود المسافر غير صحيح' })
  if (s.traveler_user_id && s.traveler_user_id !== req.user.id) return res.status(409).json({ error: 'هذه الشحنة مرتبطة بمسافر آخر' })
  await db.prepare('UPDATE shipments SET traveler_user_id=? WHERE id=?').run(req.user.id, s.id)
  await audit(req.user, 'shipment.claim', 'shipment', s.id)
  res.json({ shipment: await shipmentFor(req.user, await db.prepare('SELECT * FROM shipments WHERE id=?').get(s.id)) })
})

router.post('/:id/deliver-goods', async (req, res) => {
  if (!isChinaOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  const s = await getOfficeShipment(req, res)
  if (!s) return
  const { traveler_id, traveler_mode, traveler_rate, algeria_office_user_id } = req.body
  const t = await db.prepare('SELECT * FROM travelers WHERE id=? AND office_id=?').get(traveler_id, req.user.office_id)
  if (!t) return res.status(400).json({ error: 'اختر مسافرًا من القائمة' })
  let destId = null
  if (algeria_office_user_id) {
    const dest = await db.prepare("SELECT * FROM users WHERE id=? AND office_id=? AND branch='algeria'").get(algeria_office_user_id, req.user.office_id)
    if (!dest) return res.status(400).json({ error: 'اختر مكتب الجزائر المستلم' })
    destId = dest.id
  }
  const mode = traveler_mode === 'per_piece' ? 'per_piece' : 'per_kg'
  const rate = Number(traveler_rate) || 0
  let total = 0
  if (mode === 'per_kg' && s.weight_kg) total = s.weight_kg * rate
  else if (mode === 'per_piece' && s.pieces) total = s.pieces * rate
  const travelerCode = makeCode('TR')
  await db.prepare(
    `UPDATE shipments SET traveler_name=?, traveler_phone_china=?, traveler_phone_algeria=?, traveler_passport=?, traveler_passport_photo=?, traveler_wilaya=?, traveler_commune=?, traveler_neighborhood=?, traveler_mode=?, traveler_rate=?, traveler_total=?, traveler_code=?, traveler_user_id=?, algeria_office_user_id=?, status='assigned', updated_at=now() WHERE id=?`
  ).run(t.name, t.phone_china, t.phone_algeria, t.passport, t.passport_photo, t.wilaya, t.commune, t.neighborhood, mode, rate, round2(total), travelerCode, t.traveler_user_id || null, destId, s.id)
  await audit(req.user, 'shipment.deliver_goods', 'shipment', s.id, { traveler: t.name })
  res.json({ shipment: await shipmentFor(req.user, await db.prepare('SELECT * FROM shipments WHERE id=?').get(s.id)) })
})

router.post('/:id/handover', async (req, res) => {
  if (!isChinaOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  const s = await getOfficeShipment(req, res)
  if (!s) return
  const b = req.body || {}
  if (!b.traveler_name) return res.status(400).json({ error: 'أدخل اسم ولقب المسافر' })
  const mode = b.traveler_mode === 'per_piece' ? 'per_piece' : 'per_kg'
  const rate = Number(b.traveler_rate) || 0
  let total = 0
  if (mode === 'per_kg' && s.weight_kg) total = s.weight_kg * rate
  else if (mode === 'per_piece' && s.pieces) total = s.pieces * rate
  let passportPhoto = null
  if (b.traveler_passport_photo) { try { passportPhoto = await saveImage(b.traveler_passport_photo, { private: true }) } catch {} }
  const travelerCode = makeCode('TR')
  try {
    await db.prepare(
      `UPDATE shipments SET traveler_name=?, traveler_phone_china=?, traveler_phone_algeria=?, traveler_passport=?, traveler_passport_photo=?, traveler_wilaya=?, traveler_commune=?, traveler_neighborhood=?, traveler_departure_date=?, traveler_mode=?, traveler_rate=?, traveler_total=?, traveler_code=?, status='assigned', updated_at=now() WHERE id=?`
    ).run(
      b.traveler_name, b.traveler_phone_china || null, b.traveler_phone_algeria || null, b.traveler_passport || null,
      passportPhoto, b.traveler_wilaya || null, b.traveler_commune || null, b.traveler_neighborhood || null,
      b.traveler_departure_date || null, mode, rate, round2(total), travelerCode, s.id
    )
    await audit(req.user, 'shipment.handover', 'shipment', s.id, { traveler: b.traveler_name })
  } catch (e) {
    // تنظيف صورة الجواز إن فشل حفظ بيانات التسليم (منع ملفات يتيمة في private)
    if (passportPhoto) await deletePrivateObject(passportPhoto)
    return res.status(500).json({ error: 'تعذر حفظ بيانات التسليم — حاول لاحقًا' })
  }
  res.json({ shipment: await shipmentFor(req.user, await db.prepare('SELECT * FROM shipments WHERE id=?').get(s.id)) })
})

router.post('/:id/status', async (req, res) => {
  if (!isChinaOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  const s = await getOfficeShipment(req, res)
  if (!s) return
  const st = req.body.status
  if (!ALLOWED_STATUSES.includes(st)) return res.status(400).json({ error: 'حالة غير صحيحة' })
  await db.prepare("UPDATE shipments SET status=?, updated_at=now() WHERE id=?").run(st, s.id)
  await audit(req.user, 'shipment.status', 'shipment', s.id, { status: st })
  res.json({ shipment: await shipmentFor(req.user, await db.prepare('SELECT * FROM shipments WHERE id=?').get(s.id)) })
})

// إشعار المكتبين (الصين والجزائر) عند أي تغيير في تتبع الشحنة
async function notifyTrackingChange(s, stage, done, algeriaUserId) {
  const label = STAGE_LABELS[stage] || stage
  const title = done ? 'تحديث تتبع' : 'تراجع عن مرحلة'
  const body = `الشحنة ${s.code}: ${done ? 'أُنجزت مرحلة' : 'تُرجع عن مرحلة'} «${label}»`
  await db.prepare('INSERT INTO notifications (id, office_id, shipment_id, type, title, body) VALUES (?,?,?,?,?,?)')
    .run(uid(), s.office_id, s.id, 'tracking', title, body)
  const au = algeriaUserId || s.algeria_office_user_id
  if (au) {
    const alg = await db.prepare('SELECT office_id FROM users WHERE id=?').get(au)
    if (alg && alg.office_id && alg.office_id !== s.office_id) {
      await db.prepare('INSERT INTO notifications (id, office_id, shipment_id, type, title, body) VALUES (?,?,?,?,?,?)')
        .run(uid(), alg.office_id, s.id, 'tracking', title, body)
    }
  }
}

router.post('/:id/stage', async (req, res) => {
  const s = await db.prepare('SELECT * FROM shipments WHERE id=?').get(req.params.id)
  if (!s) return res.status(404).json({ error: 'الشحنة غير موجودة' })
  let isAssigned = req.user.role === 'traveler' && s.traveler_user_id === req.user.id
  if (!isAssigned && req.user.role === 'traveler') {
    const alloc = await db.prepare('SELECT * FROM allocations WHERE shipment_id=? AND traveler_user_id=?').get(s.id, req.user.id)
    if (alloc) isAssigned = true
  }
  if (!isAssigned) return res.status(403).json({ error: 'فقط المسافر المكلّف يمكنه تحديث مسار السلعة' })
  const { stage, status, photo, airport_difficulty } = req.body
  if (!STAGE_ORDER.includes(stage)) return res.status(400).json({ error: 'مرحلة غير صحيحة' })
  const done = status === 'done'
  const existing = await db.prepare('SELECT * FROM tracking_stages WHERE shipment_id=? AND stage=?').get(s.id, stage)
  let savedPhoto = null
  if (photo) { try { savedPhoto = await saveImage(photo) } catch {} }
  const finalPhoto = savedPhoto || (existing ? existing.photo : null)
  const finalDifficulty = stage === 'customs' ? (airport_difficulty || (existing ? existing.airport_difficulty : null)) : null
  const doneAt = done ? new Date().toISOString() : null
  if (existing) {
    await db.prepare('UPDATE tracking_stages SET status=?, photo=?, airport_difficulty=?, done_at=? WHERE shipment_id=? AND stage=?')
      .run(done ? 'done' : 'pending', finalPhoto, finalDifficulty, doneAt, s.id, stage)
  } else {
    await db.prepare('INSERT INTO tracking_stages (shipment_id, stage, status, photo, airport_difficulty, done_at) VALUES (?,?,?,?,?,?)')
      .run(s.id, stage, done ? 'done' : 'pending', finalPhoto, finalDifficulty, doneAt)
  }
  await audit(req.user, 'shipment.stage', 'shipment', s.id, { stage, done })
  await notifyTrackingChange(s, stage, done)
  res.json({ shipment: await shipmentFor(req.user, await db.prepare('SELECT * FROM shipments WHERE id=?').get(s.id)) })
})

router.post('/:id/pay-traveler', async (req, res) => {
  if (!isOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  const s = await getOfficeShipment(req, res)
  if (!s) return
  if (!s.traveler_total) return res.status(400).json({ error: 'لا توجد أجرة مسافر بعد' })
  await db.prepare('UPDATE shipments SET paid_traveler=1 WHERE id=?').run(s.id)
  await db.prepare(
    `INSERT INTO payments (id, office_id, shipment_id, kind, direction, amount, party_name, recorded_by) VALUES (?,?,?,?,?,?,?,?)`
  ).run(uid(), s.office_id, s.id, 'traveler_payout', 'out', s.traveler_total, s.traveler_name, req.user.id)
  await audit(req.user, 'shipment.pay_traveler', 'shipment', s.id)
  res.json({ shipment: await shipmentFor(req.user, await db.prepare('SELECT * FROM shipments WHERE id=?').get(s.id)) })
})

router.post('/:id/deliver', async (req, res) => {
  if (!isOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  const s = await getOfficeShipment(req, res)
  if (!s) return
  await db.prepare("UPDATE shipments SET status='delivered', paid_client=1, updated_at=now() WHERE id=?").run(s.id)
  await db.prepare(
    `INSERT INTO payments (id, office_id, shipment_id, kind, direction, amount, party_name, recorded_by) VALUES (?,?,?,?,?,?,?,?)`
  ).run(uid(), s.office_id, s.id, 'client_payment', 'in', s.client_total_final, s.client_name, req.user.id)
  await audit(req.user, 'shipment.deliver', 'shipment', s.id)
  res.json({ shipment: await shipmentFor(req.user, await db.prepare('SELECT * FROM shipments WHERE id=?').get(s.id)) })
})

router.delete('/:id', async (req, res) => {
  if (!isChinaOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  // التحقق من الملكية قبل أي حذف (منع IDOR بين المكاتب)
  const own = await db.prepare('SELECT * FROM shipments WHERE id=? AND office_id=?').get(req.params.id, req.user.office_id)
  if (!own) return res.status(404).json({ error: 'السلعة غير موجودة' })
  const id = own.id
  // الحذف في معاملة واحدة (يمنع حذفًا جزئيًا عند أي خطأ/قيد)
  try {
    await withTx(async (tx) => {
      await tx.q('DELETE FROM allocation_stages WHERE allocation_id IN (SELECT id FROM allocations WHERE shipment_id=?)', [id])
      await tx.q('DELETE FROM allocations WHERE shipment_id=?', [id])
      await tx.q('DELETE FROM tracking_stages WHERE shipment_id=?', [id])
      await tx.q('DELETE FROM payments WHERE shipment_id=?', [id])
      await tx.q('DELETE FROM shipments WHERE id=?', [id])
    })
  } catch (e) {
    if (e && e.code === '23503') return res.status(409).json({ error: 'لا يمكن حذف الشحنة لارتباطها بمستندات أخرى' })
    return res.status(500).json({ error: 'تعذر حذف الشحنة — حاول لاحقًا' })
  }
  await audit(req.user, 'shipment.delete', 'shipment', id)
  res.json({ ok: true })
})

router.post('/:id/confirm-arrival', async (req, res) => {
  if (!isOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  const s = await getOfficeShipment(req, res)
  if (!s) return
  await db.prepare("UPDATE shipments SET status='arrived', updated_at=now() WHERE id=?").run(s.id)
  const existing = await db.prepare('SELECT * FROM tracking_stages WHERE shipment_id=? AND stage=?').get(s.id, 'arrived_office')
  const nowIso = new Date().toISOString()
  if (existing) {
    await db.prepare("UPDATE tracking_stages SET status='done', done_at=? WHERE shipment_id=? AND stage=?").run(nowIso, s.id, 'arrived_office')
  } else {
    await db.prepare("INSERT INTO tracking_stages (shipment_id, stage, status, done_at) VALUES (?,?,?,?)").run(s.id, 'arrived_office', 'done', nowIso)
  }
  await audit(req.user, 'shipment.confirm_arrival', 'shipment', s.id)
  res.json({ shipment: await shipmentFor(req.user, await db.prepare('SELECT * FROM shipments WHERE id=?').get(s.id)) })
})

router.post('/:id/damage', async (req, res) => {
  if (!isOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  const s = await getOfficeShipment(req, res)
  if (!s) return
  const damaged_pieces = Number(req.body.damaged_pieces) || 0
  if (damaged_pieces <= 0) return res.status(400).json({ error: 'أدخل عدد القطع المتلفة' })
  const perPiece = s.original_rate != null && s.original_rate > 0
    ? s.original_rate
    : (s.client_mode === 'per_piece' ? (s.client_rate || 0) : ((s.client_rate || 0) * (s.weight_per_piece || 0)))
  const damage_total = round2(damaged_pieces * perPiece)
  await db.prepare("UPDATE shipments SET damaged_pieces=?, damage_total=?, updated_at=now() WHERE id=?").run(damaged_pieces, damage_total, s.id)
  await audit(req.user, 'shipment.damage', 'shipment', s.id, { damaged_pieces, damage_total })
  res.json({ shipment: await shipmentFor(req.user, await db.prepare('SELECT * FROM shipments WHERE id=?').get(s.id)) })
})

// ===== توزيع السلعة على المسافرين (حصص) =====
async function allocatedPieces(shipmentId) {
  const r = await db.prepare('SELECT COALESCE(SUM(pieces),0) AS s FROM allocations WHERE shipment_id=?').get(shipmentId)
  return Number(r?.s) || 0
}

async function deriveShipmentStatus(shipmentId) {
  const s = await db.prepare('SELECT * FROM shipments WHERE id=?').get(shipmentId)
  if (!s) return
  if (['seized', 'damaged', 'lost'].includes(s.status)) return
  const allocs = await db.prepare('SELECT * FROM allocations WHERE shipment_id=?').all(shipmentId)
  if (!allocs.length) return
  const total = Number(s.pieces) || 0
  const allocated = allocs.reduce((x, a) => x + (Number(a.pieces) || 0), 0)
  const fully = total > 0 && allocated >= total
  let status
  if (allocs.every((a) => a.status === 'delivered') && fully) status = 'delivered'
  else if (allocs.some((a) => ['in_transit', 'arrived'].includes(a.status))) status = 'in_transit'
  else if (fully) status = 'assigned'
  else status = 'received_china'
  if (status !== s.status) {
    await db.prepare('UPDATE shipments SET status=?, updated_at=now() WHERE id=?').run(status, shipmentId)
  }
}

router.post('/:id/allocations', async (req, res) => {
  if (!isChinaOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  const s = await db.prepare('SELECT * FROM shipments WHERE id=? AND office_id=?').get(req.params.id, req.user.office_id)
  if (!s) return res.status(404).json({ error: 'السلعة غير موجودة' })
  const t = await db.prepare('SELECT * FROM travelers WHERE id=? AND office_id=?').get(req.body.traveler_id, req.user.office_id)
  if (!t) return res.status(400).json({ error: 'اختر مسافرًا من القائمة' })
  const p = Number(req.body.pieces) || 0
  if (p <= 0) return res.status(400).json({ error: 'أدخل عدد القطع' })
  const total = Number(s.pieces) || 0
  const remaining = total - (await allocatedPieces(s.id))
  if (p > remaining) return res.status(400).json({ error: `المتبقي فقط ${remaining} قطعة` })
  const mode = req.body.mode === 'per_kg' ? 'per_kg' : 'per_piece'
  const rate = Number(req.body.rate) || 0
  if (rate < 0) return res.status(400).json({ error: 'السعر لا يمكن أن يكون سالبًا' })
  const wpp = Number(s.weight_per_piece) || 0
  const wkg = round2(p * wpp)
  const amount = round2(mode === 'per_kg' ? wkg * rate : p * rate)
  let destId = null
  if (req.body.algeria_office_user_id) {
    const dest = await db.prepare("SELECT * FROM users WHERE id=? AND office_id=? AND branch='algeria'").get(req.body.algeria_office_user_id, req.user.office_id)
    if (!dest) return res.status(400).json({ error: 'اختر مكتب الجزائر المستلم' })
    destId = dest.id
  }
  const id = uid()
  const code = makeCode('TR')
  await db.prepare('INSERT INTO allocations (id, code, shipment_id, office_id, traveler_id, traveler_user_id, traveler_name, traveler_phone_china, traveler_phone_algeria, traveler_passport, traveler_wilaya, traveler_commune, traveler_neighborhood, pieces, weight_per_piece, weight_kg, mode, rate, total, status, algeria_office_user_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, code, s.id, req.user.office_id, t.id, t.traveler_user_id || null, t.name, t.phone_china, t.phone_algeria, t.passport, t.wilaya, t.commune, t.neighborhood, p, wpp, wkg, mode, rate, amount, 'assigned', destId)
  await initAllocationStages(id)
  await deriveShipmentStatus(s.id)
  await audit(req.user, 'allocation.create', 'shipment', s.id)
  // إشعار للمسافر عند تخصيص شحنة له
  if (t.traveler_user_id) {
    await db.prepare('INSERT INTO notifications (id, office_id, user_id, type, title, body) VALUES (?,?,?,?,?,?)')
      .run(uid(), req.user.office_id, t.traveler_user_id, 'assignment', 'تم تخصيص شحنة لك', `تم تخصيص الشحنة ${s.code} لك من مكتب الصين.`)
  }
  const created = await db.prepare('SELECT * FROM allocations WHERE id=?').get(id)
  created.stages = await stagesOfAllocation(id)
  created.piece_price = created.mode === 'per_piece' ? (Number(created.rate) || 0) : round2((Number(created.rate) || 0) * (Number(created.weight_per_piece) || 0))
  res.json({ allocation: created })
})

router.put('/:id/allocations/:aid', async (req, res) => {
  if (!isChinaOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  const s = await db.prepare('SELECT * FROM shipments WHERE id=? AND office_id=?').get(req.params.id, req.user.office_id)
  if (!s) return res.status(404).json({ error: 'السلعة غير موجودة' })
  const a = await db.prepare('SELECT * FROM allocations WHERE id=? AND shipment_id=?').get(req.params.aid, s.id)
  if (!a) return res.status(404).json({ error: 'الحصة غير موجودة' })
  const p = Number(req.body.pieces) || 0
  if (p <= 0) return res.status(400).json({ error: 'أدخل عدد القطع' })
  const total = Number(s.pieces) || 0
  const others = (await allocatedPieces(s.id)) - (Number(a.pieces) || 0)
  const remaining = total - others
  if (p > remaining) return res.status(400).json({ error: `المتبقي فقط ${remaining} قطعة` })
  const mode = req.body.mode === 'per_kg' ? 'per_kg' : 'per_piece'
  const rate = Number(req.body.rate) || 0
  if (rate < 0) return res.status(400).json({ error: 'السعر لا يمكن أن يكون سالبًا' })
  const wpp = Number(s.weight_per_piece) || 0
  const wkg = round2(p * wpp)
  const amount = round2(mode === 'per_kg' ? wkg * rate : p * rate)
  let t = null
  if (req.body.traveler_id && req.body.traveler_id !== a.traveler_id) {
    t = await db.prepare('SELECT * FROM travelers WHERE id=? AND office_id=?').get(req.body.traveler_id, req.user.office_id)
    if (!t) return res.status(400).json({ error: 'اختر مسافرًا من القائمة' })
  }
  let destId = a.algeria_office_user_id
  if (req.body.algeria_office_user_id !== undefined) {
    if (req.body.algeria_office_user_id) {
      const dest = await db.prepare("SELECT * FROM users WHERE id=? AND office_id=? AND branch='algeria'").get(req.body.algeria_office_user_id, req.user.office_id)
      if (!dest) return res.status(400).json({ error: 'اختر مكتب الجزائر المستلم' })
      destId = dest.id
    } else destId = null
  }
  await db.prepare('UPDATE allocations SET pieces=?, weight_per_piece=?, weight_kg=?, mode=?, rate=?, total=?, traveler_id=?, traveler_user_id=?, traveler_name=?, traveler_phone_china=?, traveler_phone_algeria=?, traveler_passport=?, traveler_wilaya=?, traveler_commune=?, traveler_neighborhood=?, algeria_office_user_id=?, updated_at=now() WHERE id=?')
    .run(p, wpp, wkg, mode, rate, amount,
      t ? t.id : a.traveler_id,
      t ? (t.traveler_user_id || null) : a.traveler_user_id,
      t ? t.name : a.traveler_name,
      t ? t.phone_china : a.traveler_phone_china,
      t ? t.phone_algeria : a.traveler_phone_algeria,
      t ? t.passport : a.traveler_passport,
      t ? t.wilaya : a.traveler_wilaya,
      t ? t.commune : a.traveler_commune,
      t ? t.neighborhood : a.traveler_neighborhood,
      destId,
      a.id)
  await deriveShipmentStatus(s.id)
  const updated = await db.prepare('SELECT * FROM allocations WHERE id=?').get(a.id)
  updated.stages = await stagesOfAllocation(a.id)
  updated.piece_price = updated.mode === 'per_piece' ? (Number(updated.rate) || 0) : round2((Number(updated.rate) || 0) * (Number(updated.weight_per_piece) || 0))
  res.json({ allocation: updated })
})

router.delete('/:id/allocations/:aid', async (req, res) => {
  if (!isChinaOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  const s = await db.prepare('SELECT * FROM shipments WHERE id=? AND office_id=?').get(req.params.id, req.user.office_id)
  if (!s) return res.status(404).json({ error: 'السلعة غير موجودة' })
  const a = await db.prepare('SELECT * FROM allocations WHERE id=? AND shipment_id=?').get(req.params.aid, s.id)
  if (!a) return res.status(404).json({ error: 'الحصة غير موجودة' })
  // حذف الحصة في معاملة واحدة (يمنع حذف مراحلها ثم الفشل عند القيد)
  try {
    await withTx(async (tx) => {
      await tx.q('DELETE FROM allocation_stages WHERE allocation_id=?', [a.id])
      await tx.q('DELETE FROM allocations WHERE id=?', [a.id])
    })
  } catch (e) {
    if (e && e.code === '23503') return res.status(409).json({ error: 'لا يمكن حذف الحصة لارتباطها بمستندات أخرى' })
    return res.status(500).json({ error: 'تعذر حذف الحصة — حاول لاحقًا' })
  }
  await deriveShipmentStatus(s.id)
  await audit(req.user, 'allocation.delete', 'shipment', s.id)
  res.json({ ok: true })
})

router.post('/:id/allocations/:aid/status', async (req, res) => {
  const s = await db.prepare('SELECT * FROM shipments WHERE id=?').get(req.params.id)
  if (!s) return res.status(404).json({ error: 'السلعة غير موجودة' })
  const a = await db.prepare('SELECT * FROM allocations WHERE id=? AND shipment_id=?').get(req.params.aid, s.id)
  if (!a) return res.status(404).json({ error: 'الحصة غير موجودة' })
  const officeAllowed = isOffice(req.user) && s.office_id === req.user.office_id
  const travelerAllowed = req.user.role === 'traveler' && a.traveler_user_id === req.user.id
  if (!(officeAllowed || travelerAllowed)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  const status = req.body.status
  if (!['assigned', 'in_transit', 'arrived', 'delivered'].includes(status)) return res.status(400).json({ error: 'حالة غير صحيحة' })
  await db.prepare('UPDATE allocations SET status=?, updated_at=now() WHERE id=?').run(status, a.id)
  await deriveShipmentStatus(s.id)
  res.json({ ok: true })
})

router.post('/:id/allocations/:aid/stage', async (req, res) => {
  const s = await db.prepare('SELECT * FROM shipments WHERE id=?').get(req.params.id)
  if (!s) return res.status(404).json({ error: 'السلعة غير موجودة' })
  const a = await db.prepare('SELECT * FROM allocations WHERE id=? AND shipment_id=?').get(req.params.aid, s.id)
  if (!a) return res.status(404).json({ error: 'الحصة غير موجودة' })
  const officeAllowed = isOffice(req.user) && s.office_id === req.user.office_id
  const travelerAllowed = req.user.role === 'traveler' && a.traveler_user_id === req.user.id
  if (!(officeAllowed || travelerAllowed)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  const { stage, status, photo, airport_difficulty } = req.body
  if (!STAGE_ORDER.includes(stage)) return res.status(400).json({ error: 'مرحلة غير صحيحة' })
  const done = status === 'done'
  const existing = await db.prepare('SELECT * FROM allocation_stages WHERE allocation_id=? AND stage=?').get(a.id, stage)
  let savedPhoto = null
  if (photo) { try { savedPhoto = await saveImage(photo) } catch {} }
  const finalPhoto = savedPhoto || (existing ? existing.photo : null)
  const finalDifficulty = stage === 'customs' ? (airport_difficulty || (existing ? existing.airport_difficulty : null)) : null
  const doneAt = done ? new Date().toISOString() : null
  if (existing) {
    await db.prepare('UPDATE allocation_stages SET status=?, photo=?, airport_difficulty=?, done_at=? WHERE allocation_id=? AND stage=?')
      .run(done ? 'done' : 'pending', finalPhoto, finalDifficulty, doneAt, a.id, stage)
  } else {
    await db.prepare('INSERT INTO allocation_stages (allocation_id, stage, status, photo, airport_difficulty, done_at) VALUES (?,?,?,?,?,?)')
      .run(a.id, stage, done ? 'done' : 'pending', finalPhoto, finalDifficulty, doneAt)
  }
  await audit(req.user, 'allocation.stage', 'allocation', a.id, { stage, done })
  await notifyTrackingChange(s, stage, done, a.algeria_office_user_id)
  res.json({ ok: true })
})

router.post('/claim-allocation', async (req, res) => {
  if (req.user.role !== 'traveler') return res.status(403).json({ error: 'خاص بالمسافرين فقط' })
  const code = String(req.body.code || '').toUpperCase().trim()
  if (!code) return res.status(400).json({ error: 'أدخل كود الحصة' })
  const a = await db.prepare('SELECT * FROM allocations WHERE code=?').get(code)
  if (!a) return res.status(404).json({ error: 'لا توجد حصة بهذا الكود' })
  if (a.traveler_user_id && a.traveler_user_id !== req.user.id) return res.status(409).json({ error: 'هذه الحصة مرتبطة بمسافر آخر' })
  await db.prepare('UPDATE allocations SET traveler_user_id=?, updated_at=now() WHERE id=?').run(req.user.id, a.id)
  res.json({ ok: true, allocation: await db.prepare('SELECT * FROM allocations WHERE id=?').get(a.id) })
})

router.get('/summary', async (req, res) => {
  if (!isOffice(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
  const all = await db.prepare('SELECT * FROM shipments WHERE office_id=?').all(req.user.office_id)
  const done = all.filter((s) => ['arrived', 'delivered'].includes(s.status))
  const allocs = await db.prepare('SELECT a.* FROM allocations a JOIN shipments s ON s.id = a.shipment_id WHERE s.office_id=?').all(req.user.office_id)
  const byShip = {}
  for (const a of allocs) { (byShip[a.shipment_id] ||= []).push(a) }
  const totalClient = done.reduce((sum, s) => sum + (Number(s.client_total_final) || 0), 0)
  const totalTraveler = done.reduce((sum, s) => {
    const list = byShip[s.id]
    if (list && list.length) return sum + list.reduce((x, a) => x + (Number(a.total) || 0), 0)
    return sum + (Number(s.traveler_total) || 0)
  }, 0)
  const byStatus = {}
  for (const s of all) byStatus[s.status] = (byStatus[s.status] || 0) + 1
  res.json({
    counts: { total: all.length, done: done.length, in_progress: all.length - done.length },
    totals: { client: round2(totalClient), traveler: round2(totalTraveler), profit: round2(totalClient - totalTraveler) },
    by_status: byStatus
  })
})

router.get('/:id', async (req, res) => {
  const s = await db.prepare('SELECT * FROM shipments WHERE id=?').get(req.params.id)
  if (!s) return res.status(404).json({ error: 'السلعة غير موجودة' })
  if (isOffice(req.user)) {
    if (s.office_id !== req.user.office_id) return res.status(403).json({ error: 'لا تملك الصلاحية' })
    return res.json({ shipment: await shipmentFor(req.user, s) })
  }
  if (req.user.role === 'traveler') {
    const alloc = await db.prepare('SELECT * FROM allocations WHERE shipment_id=? AND traveler_user_id=?').get(s.id, req.user.id)
    if (s.traveler_user_id !== req.user.id && !alloc) return res.status(403).json({ error: 'لا تملك الصلاحية' })
    return res.json({ shipment: await shipmentFor(req.user, s) })
  }
  res.status(403).json({ error: 'لا تملك الصلاحية' })
})

export default router
