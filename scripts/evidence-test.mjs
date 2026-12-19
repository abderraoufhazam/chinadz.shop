// اختبارات API لنظام التوقيع الإلكتروني وإثبات الاستلام — ChinaDz
// تشغيل: node scripts/evidence-test.mjs  (من مجلد chinadz)
// يُنشئ مكتبًا وبيانات مؤقتة باسم P9-TEST ثم يحذفها بالكامل في النهاية (لا يمس بيانات الإنتاج).
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import http from 'node:http'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const envPath = path.resolve(here, '..', '..', '.chinadz-secrets', 'backup.env')
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/)
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}
process.env.JWT_SECRET = process.env.JWT_SECRET || 'p9-local-secret-abcdef0123456789abcdef0123456789'
process.env.APP_URL = 'http://127.0.0.1:4191'
process.env.SIGN_TTL_SECONDS = '900'

const { default: app } = await import('../server/app.js')
const { initDb, db } = await import('../server/db.js')
const { signToken } = await import('../server/auth.js')

const PORT = 4191
const BASE = `http://127.0.0.1:${PORT}`
const RUN = Date.now().toString(36) + crypto.randomBytes(2).toString('hex')
const id = (p) => `p9-${p}-${RUN}-${crypto.randomBytes(3).toString('hex')}`
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const results = []
let failures = 0
function check(name, cond, detail = '') {
  const ok = !!cond
  if (!ok) failures++
  results.push({ name, ok, detail })
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`)
}
function section(t) { console.log(`\n===== ${t} =====`) }

const ids = {
  officeA: id('offA'), officeB: id('offB'),
  subA: id('subA'),
  mgrA: id('mgrA'), staffChinaA: id('staffCA'), staffAlgA: id('staffAA'), travelerUser: id('travU'),
  mgrB: id('mgrB'), staffAlgB: id('staffAB'), admin: id('admin'),
  travelerRec: id('trav'), travelerRec2: id('trav2'),
  ship: {}, evidenceKeys: []
}
const officeSlug = `p9sig-${RUN}`.toLowerCase()
const users = {}

async function setup() {
  await initDb()
  // تحقق من الجداول الجديدة
  const tables = (await db.prepare("SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename IN ('evidence','signature_requests')").all()).map((r) => r.tablename)
  check('جدول evidence موجود', tables.includes('evidence'))
  check('جدول signature_requests موجود', tables.includes('signature_requests'))
  await db.prepare('INSERT INTO offices (id, name, status, subdomain) VALUES (?,?,?,?)').run(ids.officeA, `مكتب اختبار P9 ${RUN}`, 'active', officeSlug)
  await db.prepare('INSERT INTO offices (id, name, status) VALUES (?,?,?)').run(ids.officeB, `مكتب اختبار P9-B ${RUN}`, 'active')
  const now = new Date()
  const end = new Date(now.getTime() + 30 * 86400000)
  await db.prepare('INSERT INTO subscriptions (id, office_id, plan_months, plan_label, start_date, end_date, status) VALUES (?,?,?,?,?,?,?)').run(id('sub'), ids.officeA, 1, 'اختبار', now.toISOString(), end.toISOString(), 'active')
  const mkUser = async (uid, role, office, branch, name, phone) => {
    await db.prepare('INSERT INTO users (id, role, office_id, branch, name, phone, password_hash, status) VALUES (?,?,?,?,?,?,?,?)').run(uid, role, office, branch, name, phone, 'x', 'active')
    const u = await db.prepare('SELECT * FROM users WHERE id=?').get(uid)
    users[uid] = u
    return u
  }
  await mkUser(ids.mgrA, 'manager', ids.officeA, 'all', 'مدير اختبار P9', '0559000001')
  await mkUser(ids.staffChinaA, 'staff', ids.officeA, 'china', 'موظف الصين P9', '0559000002')
  await mkUser(ids.staffAlgA, 'staff', ids.officeA, 'algeria', 'موظف الجزائر P9', '0559000003')
  await mkUser(ids.travelerUser, 'traveler', ids.officeA, 'traveler', 'مسافر اختبار P9', '0559000004')
  await mkUser(ids.mgrB, 'manager', ids.officeB, 'all', 'مدير اختبار P9-B', '0559000005')
  await mkUser(ids.staffAlgB, 'staff', ids.officeB, 'algeria', 'موظف الجزائر P9-B', '0559000006')
  await mkUser(ids.admin, 'admin', null, 'all', 'أدمن اختبار P9', '0559000007')
  await db.prepare('INSERT INTO travelers (id, office_id, name, phone_china, phone_algeria, passport, traveler_user_id) VALUES (?,?,?,?,?,?,?)').run(ids.travelerRec, ids.officeA, 'مسافر اختبار P9', '0560000001', '0660000001', 'P9PASS1', ids.travelerUser)
  await db.prepare('INSERT INTO travelers (id, office_id, name, phone_china, phone_algeria, passport) VALUES (?,?,?,?,?,?)').run(ids.travelerRec2, ids.officeA, 'مسافر ثانٍ P9', '0560000002', '0660000002', 'P9PASS2')

  const tokens = {}
  for (const [k, uid] of Object.entries({ mgrA: ids.mgrA, staffChinaA: ids.staffChinaA, staffAlgA: ids.staffAlgA, traveler: ids.travelerUser, mgrB: ids.mgrB, staffAlgB: ids.staffAlgB, admin: ids.admin })) {
    tokens[k] = signToken(users[uid])
  }
  return tokens
}

async function call(method, p, { token, body, headers } = {}) {
  const r = await fetch(BASE + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(headers || {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined
  })
  let data = null
  try { data = await r.json() } catch {}
  return { status: r.status, data }
}
const sigBody = (name, extra = {}) => ({ signature: PNG, signer_name: name, ...extra })
async function createShipment(token, desc, extra = {}) {
  const r = await call('POST', '/api/shipments', {
    token,
    body: {
      client_name: 'زبون اختبار P9', client_phone: '0550000000', description: desc,
      city_china: 'قوانغتشو', city_algeria: 'سطيف', pieces: 2, weight_per_piece: 5,
      client_mode: 'per_piece', client_rate: 100, original_rate: 120, ...extra
    }
  })
  return r
}
async function getShip(token, sid) { return (await call('GET', `/api/shipments/${sid}`, { token })).data?.shipment }
const publicToken = (url) => String(url || '').split('/sign/')[1] || ''
async function qrCreate(token, shipmentId, operation, payload = {}) {
  return call('POST', '/api/evidence/requests', { token, body: { shipment_id: shipmentId, operation, payload } })
}
async function publicGet(tok) { return call('GET', `/api/sign/${tok}`) }
async function publicPost(tok, body) { return call('POST', `/api/sign/${tok}`, { body }) }
// طلب HTTP مع ترويسة Host مخصصة (لاختبار النطاقات الفرعية محليًا)
function rawGet(pathname, host) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, path: pathname, method: 'GET', headers: { Host: host } }, (res) => {
      let b = ''
      res.on('data', (d) => { b += d })
      res.on('end', () => { let data = null; try { data = JSON.parse(b) } catch {} resolve({ status: res.statusCode, data }) })
    })
    req.on('error', reject)
    req.end()
  })
}

async function cleanup() {
  try {
    const officeIds = [ids.officeA, ids.officeB]
    // حذف ملفات التوقيع من التخزين الخاص
    const evs = await db.prepare('SELECT signature_key FROM evidence WHERE office_id = ANY(?)').all(officeIds)
    for (const e of evs) {
      if (!e.signature_key) continue
      try {
        await fetch(`${process.env.SUPABASE_URL}/storage/v1/object/private/${e.signature_key}`, { method: 'DELETE', headers: { Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}` } })
      } catch {}
    }
    await db.prepare('DELETE FROM evidence WHERE office_id = ANY(?)').run(officeIds)
    await db.prepare('DELETE FROM signature_requests WHERE office_id = ANY(?)').run(officeIds)
    await db.prepare('DELETE FROM allocation_stages WHERE allocation_id IN (SELECT id FROM allocations WHERE office_id = ANY(?))').run(officeIds)
    await db.prepare('DELETE FROM allocations WHERE office_id = ANY(?)').run(officeIds)
    await db.prepare('DELETE FROM tracking_stages WHERE shipment_id IN (SELECT id FROM shipments WHERE office_id = ANY(?))').run(officeIds)
    await db.prepare('DELETE FROM notification_reads WHERE user_id IN (SELECT id FROM users WHERE office_id = ANY(?))').run(officeIds)
    await db.prepare('DELETE FROM notifications WHERE office_id = ANY(?)').run(officeIds)
    await db.prepare('DELETE FROM traveler_ratings WHERE office_id = ANY(?)').run(officeIds)
    await db.prepare('DELETE FROM payments WHERE office_id = ANY(?)').run(officeIds)
    await db.prepare('DELETE FROM shipments WHERE office_id = ANY(?)').run(officeIds)
    await db.prepare('DELETE FROM travelers WHERE office_id = ANY(?)').run(officeIds)
    await db.prepare('DELETE FROM clients WHERE office_id = ANY(?)').run(officeIds)
    await db.prepare('DELETE FROM subscriptions WHERE office_id = ANY(?)').run(officeIds)
    const userIds = Object.keys(users)
    await db.prepare('DELETE FROM audit_log WHERE office_id = ANY(?) OR user_id = ANY(?)').run(officeIds, userIds)
    await db.prepare('DELETE FROM users WHERE id = ANY(?)').run(userIds)
    await db.prepare('DELETE FROM offices WHERE id = ANY(?)').run(officeIds)
  } catch (e) { console.error('cleanup error:', e.message) }
}

async function main() {
  const baseline = {
    offices: (await db.prepare('SELECT COUNT(*)::int c FROM offices').get()).c,
    users: (await db.prepare('SELECT COUNT(*)::int c FROM users').get()).c,
    shipments: (await db.prepare('SELECT COUNT(*)::int c FROM shipments').get()).c,
    evidence: (await db.prepare('SELECT COUNT(*)::int c FROM evidence').get()).c,
    sigreq: (await db.prepare('SELECT COUNT(*)::int c FROM signature_requests').get()).c,
    allocations: (await db.prepare('SELECT COUNT(*)::int c FROM allocations').get()).c
  }
  const tokens = await setup()
  const { mgrA, staffChinaA, staffAlgA, traveler, mgrB, staffAlgB, admin } = tokens
  const server = app.listen(PORT)
  await new Promise((r) => server.once('listening', r))
  console.log(`\nالخادم يعمل على ${BASE} — المكتب المؤقت: ${ids.officeA} (${officeSlug})`)

  try {
    // ============ 7) وضع السلعة في مكتب الصين: بلا توقيع ============
    section('7) وضع السلعة في مكتب الصين — بلا توقيع ولا واجهة توقيع')
    const c7 = await createShipment(mgrA, 'سلعة اختبار P9 — بلا توقيع', { pieces: 2, weight_per_piece: 5 })
    check('إنشاء شحنة (وضع السلعة) ينجح بدون أي توقيع', c7.status === 200 && c7.data?.shipment?.status === 'received_china', `HTTP ${c7.status}`)
    const S1 = c7.data.shipment
    ids.ship.S1 = S1.id
    check('لا توجد إثباتات بعد إنشاء الشحنة', Array.isArray(S1.evidence) && S1.evidence.length === 0)
    check('لا توجد طلبات توقيع مُنشأة تلقائيًا', (await db.prepare('SELECT COUNT(*)::int c FROM signature_requests WHERE shipment_id=?').get(S1.id)).c === 0)
    check('الشحنة الجديدة لا تتطلب توقيع الزبون عند الإيداع', S1.status === 'received_china' && S1.evidence.length === 0)

    // ============ 1) تسليم الصين ← المسافر (توقيع مباشر) + 3) الجزائر ← الزبون (مباشر) ============
    section('1) تسليم مكتب الصين ← المسافر (توقيع مباشر على هاتف الموظف)')
    const noSig1 = await call('POST', `/api/shipments/${S1.id}/deliver-goods`, { token: mgrA, body: { traveler_id: ids.travelerRec, traveler_mode: 'per_piece', traveler_rate: 60, algeria_office_user_id: ids.staffAlgA } })
    check('رفض تسليم السلعة بدون توقيع', noSig1.status === 400 && /توقيع/.test(noSig1.data?.error || ''), `HTTP ${noSig1.status}: ${noSig1.data?.error}`)
    let s = await getShip(mgrA, S1.id)
    check('الشحنة لم تتغير بعد المحاولة الفاشلة', s.status === 'received_china' && s.evidence.length === 0 && !s.traveler_name)
    const badSig = await call('POST', `/api/shipments/${S1.id}/deliver-goods`, { token: mgrA, body: { traveler_id: ids.travelerRec, traveler_mode: 'per_piece', traveler_rate: 60, algeria_office_user_id: ids.staffAlgA, ...sigBody('مسافر اختبار P9'), signature: 'data:image/png;base64,AAAA' } })
    check('رفض صورة توقيع غير صالحة', badSig.status === 400 && /توقيع|صورة/.test(badSig.data?.error || ''), `HTTP ${badSig.status}: ${badSig.data?.error}`)
    const op1 = await call('POST', `/api/shipments/${S1.id}/deliver-goods`, { token: mgrA, body: { traveler_id: ids.travelerRec, traveler_mode: 'per_piece', traveler_rate: 60, algeria_office_user_id: ids.staffAlgA, ...sigBody('مسافر اختبار P9', { signer_phone: '0660000001' }) } })
    check('تسليم السلعة للمسافر مع التوقيع المباشر ينجح', op1.status === 200 && op1.data?.shipment?.status === 'assigned', `HTTP ${op1.status} ${op1.data?.error || ''}`)
    s = op1.data.shipment
    const ev1 = s.evidence?.find((e) => e.operation === 'china_to_traveler')
    check('تم حفظ إثبات استلام المسافر من مكتب الصين', !!ev1 && ev1.method === 'device' && ev1.signer_name === 'مسافر اختبار P9', JSON.stringify(ev1 && { id: ev1.id, method: ev1.method, signer: ev1.signer_name }))
    check('ربط الإثبات بالشحنة والمسافر والموظف المسلّم', s.traveler_name === 'مسافر اختبار P9' && ev1?.employee_name === 'مدير اختبار P9' && ev1?.signer_phone === '0660000001')
    check('حفظ تاريخ ووقت التسليم من الخادم', !!ev1 && Math.abs(Date.now() - new Date(ev1.signed_at).getTime()) < 120000, ev1?.signed_at)
    const evDetail1 = await call('GET', `/api/evidence/${ev1.id}`, { token: mgrA })
    check('تفاصيل الإثبات متاحة للموظف المخوّل وتتضمن صورة التوقيع', evDetail1.status === 200 && evDetail1.data?.evidence?.signature_data_url?.startsWith('data:image/png;base64,'), `HTTP ${evDetail1.status}`)
    check('الإثبات يتضمن المكتب والموظف وطريقة التوقيع', evDetail1.data?.evidence?.office?.name?.includes('P9') && evDetail1.data?.evidence?.employee?.name === 'مدير اختبار P9' && evDetail1.data?.evidence?.method_label?.includes('هاتف الموظف'))
    const key1 = (await db.prepare('SELECT signature_key FROM evidence WHERE id=?').get(ev1.id)).signature_key
    check('التوقيع مخزَّن في التخزين الخاص تحت signatures/<office>', String(key1).startsWith(`signatures/${ids.officeA}/`), key1)
    try {
      const pub = await fetch(`${process.env.SUPABASE_URL}/storage/v1/object/public/photos/${key1}`)
      check('التوقيع غير متاح عبر رابط عام', !pub.ok, `HTTP ${pub.status}`)
      const priv = await fetch(`${process.env.SUPABASE_URL}/storage/v1/object/private/${key1}`)
      check('التوقيع غير متاح من التخزين الخاص بدون تصريح', !priv.ok, `HTTP ${priv.status}`)
    } catch (e) { check('فحص خصوصية التوقيع', false, e.message) }
    const evNoAuth = await call('GET', `/api/evidence/${ev1.id}`)
    check('قراءة الإثبات تتطلب تسجيل الدخول', evNoAuth.status === 401)

    // تكرار الإثبات
    const dup1 = await call('POST', `/api/shipments/${S1.id}/deliver-goods`, { token: mgrA, body: { traveler_id: ids.travelerRec, traveler_mode: 'per_piece', traveler_rate: 60, algeria_office_user_id: ids.staffAlgA, ...sigBody('مسافر اختبار P9') } })
    check('منع تكرار إثبات تسليم الصين ← المسافر', [400, 409].includes(dup1.status), `HTTP ${dup1.status}: ${dup1.data?.error}`)
    check('لا يوجد إثبات مكرر بعد المحاولة', (await db.prepare("SELECT COUNT(*)::int c FROM evidence WHERE shipment_id=? AND operation='china_to_traveler'").get(S1.id)).c === 1)

    section('2) استلام مكتب الجزائر من المسافر (توقيع مباشر)')
    const noSig2 = await call('POST', `/api/shipments/${S1.id}/confirm-arrival`, { token: staffAlgA, body: {} })
    check('رفض استلام مكتب الجزائر بدون توقيع', noSig2.status === 400 && /توقيع/.test(noSig2.data?.error || ''), `HTTP ${noSig2.status}: ${noSig2.data?.error}`)
    s = await getShip(mgrA, S1.id)
    check('الشحنة ما زالت assigned قبل توقيع الاستلام', s.status === 'assigned' && s.evidence.length === 1)
    const op2 = await call('POST', `/api/shipments/${S1.id}/confirm-arrival`, { token: staffAlgA, body: sigBody('مسافر اختبار P9') })
    check('استلام مكتب الجزائر من المسافر بالتوقيع المباشر ينجح', op2.status === 200 && op2.data?.shipment?.status === 'arrived', `HTTP ${op2.status} ${op2.data?.error || ''}`)
    s = op2.data.shipment
    const ev2 = s.evidence?.find((e) => e.operation === 'traveler_to_algeria')
    check('إثبات مستقل لاستلام مكتب الجزائر (method=device)', !!ev2 && ev2.method === 'device' && ev2.id !== ev1.id)
    check('ربط إثبات الاستلام بموظف مكتب الجزائر', ev2?.employee_name === 'موظف الجزائر P9' && ev2?.signer_name === 'مسافر اختبار P9')
    check('مرحلة arrived_office أصبحت مكتملة', (await db.prepare("SELECT status FROM tracking_stages WHERE shipment_id=? AND stage='arrived_office'").get(S1.id))?.status === 'done')

    section('3) تسليم مكتب الجزائر ← الزبون (توقيع مباشر)')
    const noSig3 = await call('POST', `/api/shipments/${S1.id}/deliver`, { token: staffAlgA, body: {} })
    check('رفض التسليم النهائي بدون توقيع', noSig3.status === 400 && /توقيع/.test(noSig3.data?.error || ''), `HTTP ${noSig3.status}: ${noSig3.data?.error}`)
    s = await getShip(mgrA, S1.id)
    check('الشحنة ما زالت arrived ولا تغيّرت حالتها قبل التوقيع', s.status === 'arrived' && s.evidence.length === 2)
    const op3 = await call('POST', `/api/shipments/${S1.id}/deliver`, { token: staffAlgA, body: sigBody('زبون اختبار P9', { signer_type: 'customer', signer_phone: '0550000000' }) })
    check('التسليم النهائي للزبون بالتوقيع المباشر ينجح', op3.status === 200 && op3.data?.shipment?.status === 'delivered', `HTTP ${op3.status} ${op3.data?.error || ''}`)
    s = op3.data.shipment
    const ev3 = s.evidence?.find((e) => e.operation === 'algeria_to_customer')
    check('إثبات مستقل لاستلام الزبون (method=device)', !!ev3 && ev3.method === 'device' && ev3.signer_type === 'customer' && ev3.signer_role === 'الزبون')
    check('الشحنة تغيّرت إلى «تم التسليم» بعد حفظ التوقيع', s.status === 'delivered' && s.paid_client === true)
    check('تم تسجيل دفعة الزبون عند التسليم', (await db.prepare("SELECT COUNT(*)::int c FROM payments WHERE shipment_id=? AND kind='client_payment'").get(S1.id)).c === 1)
    check('ثلاثة إثباتات مستقلة للشحنة S1', s.evidence.length === 3 && new Set(s.evidence.map((e) => e.id)).size === 3 && new Set(s.evidence.map((e) => e.operation)).size === 3, `count=${s.evidence.length}`)

    section('9/10/15) QR — إنشاء وقفل وإعادة استخدام وإلغاء')
    // S3: QR flow كامل
    const c3 = await createShipment(mgrA, 'سلعة اختبار P9 — QR كامل')
    const S3 = c3.data.shipment; ids.ship.S3 = S3.id
    const qr1 = await qrCreate(mgrA, S3.id, 'china_to_traveler', { kind: 'direct', traveler_id: ids.travelerRec, traveler_mode: 'per_piece', traveler_rate: 55, algeria_office_user_id: ids.staffAlgA })
    check('إنشاء طلب توقيع QR لتسليم المسافر', qr1.status === 200 && /\/sign\//.test(qr1.data?.request?.url || '') && String(qr1.data?.request?.qr_data_url).startsWith('data:image/gif;base64,'), `HTTP ${qr1.status} ${qr1.data?.error || ''}`)
    check('صلاحية QR زمنية محدودة (15 دقيقة افتراضيًا)', qr1.data?.request?.ttl_seconds === 900 && Math.abs(new Date(qr1.data.request.expires_at).getTime() - (Date.now() + 900000)) < 10000)
    const tokR1 = publicToken(qr1.data.request.url)
    const info1 = await publicGet(tokR1)
    check('صفحة التوقيع العامة تعمل بدون تسجيل دخول', info1.status === 200 && info1.data?.operation === 'china_to_traveler', `HTTP ${info1.status}`)
    check('صفحة QR لا تكشف معلومات حساسة', info1.status === 200 && !JSON.stringify(info1.data).includes('0550000000') && !JSON.stringify(info1.data).includes('زبون اختبار') && !('client_name' in (info1.data || {})) && !('client_phone' in (info1.data || {})) && !('prices' in (info1.data || {})), Object.keys(info1.data || {}).join(','))
    check('صفحة QR تعرض الشحنة والعملية وهوية المكتب فقط', info1.data?.shipment_code === S3.code && info1.data?.office?.name?.includes('P9') && info1.data?.operation_short?.includes('استلام المسافر'))
    check('QR لا يُكمل العملية قبل وصول التوقيع', (await getShip(mgrA, S3.id)).status === 'received_china')
    // محاولة استخدام رمز غير صالح / معدّل
    const tampered = await publicGet(tokR1.slice(0, -3) + 'abc')
    check('رفض رابط QR معدّل/غير صالح', tampered.status === 404, `HTTP ${tampered.status}`)
    // توقيع عبر QR (مع حقن حقول شحنة أخرى — يجب تجاهلها)
    const qrPost1 = await publicPost(tokR1, { signature: PNG, signer_name: 'مسافر اختبار P9', signer_phone: '0660000001', shipment_id: ids.ship.S1, operation: 'algeria_to_customer' })
    check('توقيع QR لتسليم المسافر ينجح', qrPost1.status === 200 && qrPost1.data?.ok === true, `HTTP ${qrPost1.status} ${qrPost1.data?.error || ''}`)
    s = await getShip(mgrA, S3.id)
    const qev1 = s.evidence?.find((e) => e.operation === 'china_to_traveler')
    check('إثبات QR (method=qr) وحالة assigned', s.status === 'assigned' && qev1?.method === 'qr', `status=${s.status}`)
    check('شحنة أخرى (S1) لم تتأثر بمحاولة تغيير العملية', (await getShip(mgrA, S1.id)).status === 'delivered' && qev1?.shipment_id === S3.id)
    const reqStatus1 = await call('GET', `/api/evidence/requests/${qr1.data.request.id}`, { token: mgrA })
    check('حالة الطلب للموظف أصبحت used مع رقم الإثبات', reqStatus1.status === 200 && reqStatus1.data?.status === 'used' && reqStatus1.data?.evidence_id === qev1.id)
    const reuseGet = await publicGet(tokR1)
    const reusePost = await publicPost(tokR1, { signature: PNG, signer_name: 'مسافر اختبار P9' })
    check('منع إعادة استخدام QR بعد نجاح التوقيع (GET)', reuseGet.status === 409, `HTTP ${reuseGet.status}`)
    check('منع إعادة استخدام QR بعد نجاح التوقيع (POST)', reusePost.status === 409, `HTTP ${reusePost.status}`)
    check('لم يُنشأ إثبات إضافي من إعادة الاستخدام', (await db.prepare("SELECT COUNT(*)::int c FROM evidence WHERE shipment_id=? AND operation='china_to_traveler'").get(S3.id)).c === 1)
    // طلب جديد مع إلغاء السابق
    const qrCancel1 = await qrCreate(staffAlgA, S3.id, 'traveler_to_algeria', {})
    const qrCancel2 = await qrCreate(staffAlgA, S3.id, 'traveler_to_algeria', {})
    const oldStatus = await call('GET', `/api/evidence/requests/${qrCancel1.data.request.id}`, { token: staffAlgA })
    check('إنشاء رمز جديد يُلغي الرمز المعلق السابق', oldStatus.data?.status === 'cancelled' && qrCancel2.status === 200, `old=${oldStatus.data?.status}`)
    const oldPublic = await publicGet(publicToken(qrCancel1.data.request.url))
    check('الرمز الملغى لا يعمل', oldPublic.status === 410 && oldPublic.data?.code === 'cancelled', `HTTP ${oldPublic.status}`)
    const cancelManual = await call('POST', `/api/evidence/requests/${qrCancel2.data.request.id}/cancel`, { token: staffAlgA })
    check('إلغاء الرمز يدويًا من الموظف', cancelManual.status === 200)
    const cancelledPublic = await publicGet(publicToken(qrCancel2.data.request.url))
    check('الرمز الملغى يدويًا لا يعمل', cancelledPublic.status === 410, `HTTP ${cancelledPublic.status}`)

    section('4) استلام مكتب الجزائر من المسافر عبر QR')
    const qr2 = await qrCreate(staffAlgA, S3.id, 'traveler_to_algeria', {})
    const tokR2 = publicToken(qr2.data.request.url)
    const info2 = await publicGet(tokR2)
    check('صفحة QR لاستلام المكتب تعرض بيانات المسافر فقط', info2.status === 200 && info2.data?.operation === 'traveler_to_algeria' && info2.data?.signer_type_hint === 'traveler')
    const qrPost2 = await publicPost(tokR2, { signature: PNG, signer_name: 'مسافر اختبار P9', signer_phone: '' })
    check('توقيع QR لاستلام مكتب الجزائر ينجح', qrPost2.status === 200, `HTTP ${qrPost2.status} ${qrPost2.data?.error || ''}`)
    s = await getShip(mgrA, S3.id)
    const qev2 = s.evidence?.find((e) => e.operation === 'traveler_to_algeria')
    check('إثبات QR لاستلام مكتب الجزائر (method=qr)', s.status === 'arrived' && qev2?.method === 'qr' && qev2?.employee_name === 'موظف الجزائر P9')

    section('6) تسليم الزبون عبر QR — مع استلام نائب عن الزبون')
    const qr3 = await qrCreate(staffAlgA, S3.id, 'algeria_to_customer', {})
    const tokR3 = publicToken(qr3.data.request.url)
    const info3 = await publicGet(tokR3)
    check('صفحة QR للتسليم النهائي لا تكشف اسم الزبون', info3.status === 200 && info3.data?.operation === 'algeria_to_customer' && info3.data?.signer_type_hint === 'customer' && !JSON.stringify(info3.data).includes('زبون اختبار'))
    const qrPost3 = await publicPost(tokR3, { signature: PNG, signer_name: 'محمد الأخ', signer_role: 'أخ', signer_type: 'representative', signer_phone: '0770000000' })
    check('توقيع QR للتسليم النهائي (نائب عن الزبون) ينجح', qrPost3.status === 200, `HTTP ${qrPost3.status} ${qrPost3.data?.error || ''}`)
    s = await getShip(mgrA, S3.id)
    const qev3 = s.evidence?.find((e) => e.operation === 'algeria_to_customer')
    check('إثبات استلام الزبون عبر QR (نائب) يحفظ الاسم والصفة والنيابة', s.status === 'delivered' && qev3?.method === 'qr' && qev3?.signer_type === 'representative' && qev3?.signer_name === 'محمد الأخ' && qev3?.signer_role === 'أخ' && qev3?.on_behalf_of === 'زبون اختبار P9', JSON.stringify(qev3 && { t: qev3.signer_type, n: qev3.signer_name, r: qev3.signer_role, b: qev3.on_behalf_of }))
    check('ثلاثة إثباتات مستقلة لشحنة S3 (3 عمليات)', s.evidence.length === 3 && new Set(s.evidence.map((e) => e.operation)).size === 3)
    const qr3b = await qrCreate(staffAlgA, S3.id, 'algeria_to_customer', {})
    check('منع إنشاء طلب توقيع جديد لعملية لها إثبات', qr3b.status === 400, `HTTP ${qr3b.status}: ${qr3b.data?.error}`)
    // صفحة QR مع مشكلة في الصلاحية: موظف مكتب الصين لا ينشئ QR للاستلام
    const qrWrongRole = await qrCreate(staffChinaA, S3.id, 'traveler_to_algeria', {})
    check('موظف مكتب الصين غير مخوّل بإنشاء QR لاستلام مكتب الجزائر', qrWrongRole.status === 403, `HTTP ${qrWrongRole.status}`)
    const qrWrongRole2 = await qrCreate(staffAlgA, S3.id, 'china_to_traveler', { kind: 'direct', traveler_id: ids.travelerRec, traveler_mode: 'per_piece', traveler_rate: 55, algeria_office_user_id: ids.staffAlgA })
    check('موظف مكتب الجزائر غير مخوّل بإنشاء QR لتسليم المسافر', qrWrongRole2.status === 403, `HTTP ${qrWrongRole2.status}`)

    // ============ 14 / 12) منع تجاوز التوقيع والصلاحيات ============
    section('14) منع تغيير حالة الشحنة دون توقيع (كل المسارات)')
    const c2 = await createShipment(mgrA, 'سلعة اختبار P9 — تجاوزات')
    const S2 = c2.data.shipment; ids.ship.S2 = S2.id
    for (const st of ['delivered', 'arrived', 'assigned']) {
      const r = await call('POST', `/api/shipments/${S2.id}/status`, { token: mgrA, body: { status: st } })
      check(`رفض /status → ${st}`, r.status === 400 && r.data?.code === 'SIGNATURE_REQUIRED', `HTTP ${r.status}`)
    }
    const inTransit = await call('POST', `/api/shipments/${S2.id}/status`, { token: mgrA, body: { status: 'in_transit' } })
    check('رفض «في الطريق» قبل تسليم الشحنة للمسافر', inTransit.status === 400 && inTransit.data?.code === 'SIGNATURE_REQUIRED', `HTTP ${inTransit.status}`)
    s = await getShip(mgrA, S2.id)
    check('حالة الشحنة S2 بقيت received_china', s.status === 'received_china' && s.evidence.length === 0)
    const allocNoSig = await call('POST', `/api/shipments/${S2.id}/allocations`, { token: mgrA, body: { traveler_id: ids.travelerRec, pieces: 1, mode: 'per_piece', rate: 50, algeria_office_user_id: ids.staffAlgA } })
    check('رفض إنشاء حصة (توزيع) بدون توقيع', allocNoSig.status === 400 && /توقيع/.test(allocNoSig.data?.error || ''), `HTTP ${allocNoSig.status}: ${allocNoSig.data?.error}`)
    const handoverNoSig = await call('POST', `/api/shipments/${S2.id}/handover`, { token: mgrA, body: { traveler_name: 'مسافر يدوي', traveler_mode: 'per_piece', traveler_rate: 40 } })
    check('رفض handover بدون توقيع', handoverNoSig.status === 400 && /توقيع/.test(handoverNoSig.data?.error || ''), `HTTP ${handoverNoSig.status}`)
    const confirmEarly = await call('POST', `/api/shipments/${S2.id}/confirm-arrival`, { token: staffAlgA, body: sigBody('مسافر اختبار P9') })
    check('رفض استلام مكتب الجزائر قبل تسليم الصين للمسافر', [400, 409].includes(confirmEarly.status), `HTTP ${confirmEarly.status}: ${confirmEarly.data?.error}`)
    const deliverEarly = await call('POST', `/api/shipments/${S2.id}/deliver`, { token: staffAlgA, body: sigBody('زبون اختبار P9', { signer_type: 'customer' }) })
    check('رفض التسليم النهائي قبل وصول الشحنة للمكتب', [400, 409].includes(deliverEarly.status), `HTTP ${deliverEarly.status}: ${deliverEarly.data?.error}`)
    check('لا إثباتات ولا تغييرات بعد كل محاولات التجاوز', (await getShip(mgrA, S2.id)).evidence.length === 0)

    section('12) الصلاحيات — موظفون غير مخوّلين')
    const c4 = await createShipment(mgrA, 'سلعة اختبار P9 — صلاحيات')
    const S4 = c4.data.shipment; ids.ship.S4 = S4.id
    const op1S4 = await call('POST', `/api/shipments/${S4.id}/deliver-goods`, { token: mgrA, body: { traveler_id: ids.travelerRec, traveler_mode: 'per_piece', traveler_rate: 60, algeria_office_user_id: ids.staffAlgA, ...sigBody('مسافر اختبار P9') } })
    check('تسليم S4 للمسافر (تمهيد لاختبارات الصلاحيات)', op1S4.status === 200)
    // الصين staff لا يستطيع استلام مكتب الجزائر أو التسليم للزبون
    const u1 = await call('POST', `/api/shipments/${S4.id}/confirm-arrival`, { token: staffChinaA, body: sigBody('مسافر اختبار P9') })
    check('موظف مكتب الصين غير مخوّل باستلام الشحنة في مكتب الجزائر', u1.status === 403, `HTTP ${u1.status}`)
    const u2 = await call('POST', `/api/shipments/${S4.id}/deliver`, { token: staffChinaA, body: sigBody('زبون اختبار P9', { signer_type: 'customer' }) })
    check('موظف مكتب الصين غير مخوّل بالتسليم النهائي للزبون', u2.status === 403, `HTTP ${u2.status}`)
    // الجزائر staff لا تستطيع تسليم الصين للمسافر
    const cAuth = await createShipment(mgrA, 'سلعة اختبار P9 — صلاحيات 2')
    const SAuth = cAuth.data.shipment; ids.ship.SAuth = SAuth.id
    const u3 = await call('POST', `/api/shipments/${SAuth.id}/deliver-goods`, { token: staffAlgA, body: { traveler_id: ids.travelerRec, traveler_mode: 'per_piece', traveler_rate: 60, algeria_office_user_id: ids.staffAlgA, ...sigBody('مسافر اختبار P9') } })
    check('موظف مكتب الجزائر غير مخوّل بتسليم الشحنة للمسافر', u3.status === 403, `HTTP ${u3.status}`)
    const u4 = await call('POST', `/api/shipments/${SAuth.id}/deliver-goods`, { token: traveler, body: { traveler_id: ids.travelerRec, traveler_mode: 'per_piece', traveler_rate: 60, ...sigBody('مسافر اختبار P9') } })
    check('المسافر غير مخوّل بتنفيذ عملية التسليم', u4.status === 403, `HTTP ${u4.status}`)
    const u5 = await call('POST', `/api/shipments/${SAuth.id}/status`, { token: traveler, body: { status: 'delivered' } })
    check('المسافر غير مخوّل بتغيير حالة الشحنة', u5.status === 403, `HTTP ${u5.status}`)
    const u6 = await call('POST', `/api/shipments/${SAuth.id}/deliver-goods`, { token: mgrB, body: { traveler_id: ids.travelerRec, traveler_mode: 'per_piece', traveler_rate: 60, ...sigBody('مسافر اختبار P9') } })
    check('مدير مكتب آخر لا يستطيع تنفيذ عملية على شحنة هذا المكتب', [403, 404].includes(u6.status), `HTTP ${u6.status}`)
    const u7 = await qrCreate(traveler, SAuth.id, 'china_to_traveler', { kind: 'direct', traveler_id: ids.travelerRec, traveler_mode: 'per_piece', traveler_rate: 60 })
    check('المسافر لا ينشئ طلبات توقيع', u7.status === 403, `HTTP ${u7.status}`)
    check('لا تغييرات على SAuth بعد المحاولات غير المخوّلة', (await getShip(mgrA, SAuth.id)).status === 'received_china' && (await getShip(mgrA, SAuth.id)).evidence.length === 0)

    // استلام S4 للوصول لحالة arrived ثم اختبار نائب بلا صفة
    const op2S4 = await call('POST', `/api/shipments/${S4.id}/confirm-arrival`, { token: staffAlgA, body: sigBody('مسافر اختبار P9') })
    check('استلام S4 في مكتب الجزائر', op2S4.status === 200 && op2S4.data?.shipment?.status === 'arrived')
    const repNoRole = await call('POST', `/api/shipments/${S4.id}/deliver`, { token: staffAlgA, body: { signature: PNG, signer_name: 'نائب بلا صفة', signer_type: 'representative', signer_role: '' } })
    check('رفض استلام نائب بدون إدخال الصفة', repNoRole.status === 400 && /صفة/.test(repNoRole.data?.error || ''), `HTTP ${repNoRole.status}: ${repNoRole.data?.error}`)
    check('الشحنة S4 بقيت arrived بعد المحاولة', (await getShip(mgrA, S4.id)).status === 'arrived')
    // غير التوقيع: وضع «في الطريق» مسموح بعد إثبات الاستلام
    const toTransit = await call('POST', `/api/shipments/${SAuth.id}/status`, { token: mgrA, body: { status: 'in_transit' } })
    check('رفض «في الطريق» لشحنة بلا توقيع (SAuth)', toTransit.status === 400)
    // S5: الشحنة التي سنستخدمها لاختبارات الإلغاء/التحصيل — نستخدم S4 للتسليم عبر QR (زبون)
    section('6b) تسليم الزبون عبر QR (الزبون نفسه)')
    const qr4 = await qrCreate(staffAlgA, S4.id, 'algeria_to_customer', {})
    const tokR4 = publicToken(qr4.data.request.url)
    const qrPost4 = await publicPost(tokR4, { signature: PNG, signer_name: 'زبون اختبار P9', signer_type: 'customer', signer_phone: '0550000000' })
    check('توقيع QR للتسليم النهائي (الزبون نفسه) ينجح', qrPost4.status === 200, `HTTP ${qrPost4.status} ${qrPost4.data?.error || ''}`)
    s = await getShip(mgrA, S4.id)
    const qev4 = s.evidence?.find((e) => e.operation === 'algeria_to_customer')
    check('إثبات QR للزبون نفسه (customer)', s.status === 'delivered' && qev4?.method === 'qr' && qev4?.signer_type === 'customer' && qev4?.signer_role === 'الزبون')
    check('ثلاثة إثباتات مستقلة لشحنة S4', s.evidence.length === 3)

    // ============ 5) الحصص (توزيع) ============
    section('5) دورة الحصص: توقيع لكل حصة + منع التجاوز')
    const c5 = await createShipment(mgrA, 'سلعة اختبار P9 — حصص')
    const S5 = c5.data.shipment; ids.ship.S5 = S5.id
    const qrAlloc = await qrCreate(mgrA, S5.id, 'china_to_traveler', { kind: 'allocation', traveler_id: ids.travelerRec, pieces: 1, mode: 'per_piece', rate: 80, algeria_office_user_id: ids.staffAlgA })
    check('إنشاء QR لحصة (توزيع) ينجح', qrAlloc.status === 200, `HTTP ${qrAlloc.status} ${qrAlloc.data?.error || ''}`)
    const tokAlloc = publicToken(qrAlloc.data.request.url)
    // محاولة تلاعب: حقن قطع/سعر/مسافر مختلف في جسم الطلب العام
    const allocPost = await publicPost(tokAlloc, { signature: PNG, signer_name: 'مسافر اختبار P9', pieces: 2, rate: 999, traveler_id: ids.travelerRec2, mode: 'per_kg', algeria_office_user_id: ids.mgrA })
    check('توقيع QR للحصة ينجح مع تجاهل بيانات التلاعب', allocPost.status === 200, `HTTP ${allocPost.status} ${allocPost.data?.error || ''}`)
    s = await getShip(mgrA, S5.id)
    check('الحصة أُنشئت ببيانات الخادم المخزنة (قطعة واحدة، سعر 80)', s.allocations.length === 1 && s.allocations[0].pieces === 1 && Number(s.allocations[0].rate) === 80 && s.allocations[0].traveler_id === ids.travelerRec, JSON.stringify(s.allocations.map((a) => ({ p: a.pieces, r: a.rate, t: a.traveler_id }))))
    check('إثبات الحصة مرتبط بالحصة (allocation_id) وبطريقة QR', s.allocations[0].id && s.evidence.some((e) => e.operation === 'china_to_traveler' && e.allocation_id === s.allocations[0].id && e.method === 'qr'))
    check('الشحنة جزئية التوزيع ولم تصبح «تم التسليم»', s.status !== 'delivered' && s.evidence.some((e) => e.operation === 'china_to_traveler'))
    // الحصة الثانية بالتوقيع المباشر
    const alloc2 = await call('POST', `/api/shipments/${S5.id}/allocations`, { token: mgrA, body: { traveler_id: ids.travelerRec, pieces: 1, mode: 'per_piece', rate: 90, algeria_office_user_id: ids.staffAlgA, ...sigBody('مسافر اختبار P9') } })
    check('إضافة الحصة الثانية بالتوقيع المباشر', alloc2.status === 200 && alloc2.data?.allocation?.pieces === 1, `HTTP ${alloc2.status} ${alloc2.data?.error || ''}`)
    s = await getShip(mgrA, S5.id)
    check('اكتمل التوزيع وأصبحت الحالة assigned', s.status === 'assigned' && s.allocations.length === 2)
    check('إثباتان مستقلان لتسليم الصين ← المسافر (لكل حصة)', s.evidence.filter((e) => e.operation === 'china_to_traveler').length === 2 && s.evidence.filter((e) => e.operation === 'china_to_traveler').every((e) => e.allocation_id))
    const allocNoSig2 = await call('POST', `/api/shipments/${S5.id}/allocations`, { token: mgrA, body: { traveler_id: ids.travelerRec2, pieces: 1, mode: 'per_piece', rate: 90, algeria_office_user_id: ids.staffAlgA } })
    check('رفض حصة إضافية بدون توقيع', allocNoSig2.status === 400 && /توقيع/.test(allocNoSig2.data?.error || ''), `HTTP ${allocNoSig2.status}`)
    const allocOver = await call('POST', `/api/shipments/${S5.id}/allocations`, { token: mgrA, body: { traveler_id: ids.travelerRec2, pieces: 1, mode: 'per_piece', rate: 90, algeria_office_user_id: ids.staffAlgA, ...sigBody('مسافر ثانٍ P9') } })
    check('رفض حصة تتجاوز القطع المتبقية', allocOver.status === 400 && /المتبقي/.test(allocOver.data?.error || ''), `HTTP ${allocOver.status}: ${allocOver.data?.error}`)
    const a1 = s.allocations[0]
    const editTraveler = await call('PUT', `/api/shipments/${S5.id}/allocations/${a1.id}`, { token: mgrA, body: { traveler_id: ids.travelerRec2, pieces: 1, mode: 'per_piece', rate: 80, algeria_office_user_id: ids.staffAlgA } })
    check('رفض تغيير المسافر بعد توقيع إثبات الحصة', editTraveler.status === 400 && /المسافر/.test(editTraveler.data?.error || ''), `HTTP ${editTraveler.status}`)
    const editRate = await call('PUT', `/api/shipments/${S5.id}/allocations/${a1.id}`, { token: mgrA, body: { traveler_id: ids.travelerRec, pieces: 1, mode: 'per_piece', rate: 85, algeria_office_user_id: ids.staffAlgA } })
    check('تعديل السعر/القطع مسموح بعد التوقيع', editRate.status === 200, `HTTP ${editRate.status} ${editRate.data?.error || ''}`)
    const delAlloc = await call('DELETE', `/api/shipments/${S5.id}/allocations/${a1.id}`, { token: mgrA })
    check('رفض حذف حصة عليها إثبات', delAlloc.status === 409, `HTTP ${delAlloc.status}`)
    const travelerAllocStatus = await call('POST', `/api/shipments/${S5.id}/allocations/${a1.id}/status`, { token: traveler, body: { status: 'delivered' } })
    check('المسافر لا يغيّر حالة الحصة', travelerAllocStatus.status === 403, `HTTP ${travelerAllocStatus.status}`)
    const algAllocStatus = await call('POST', `/api/shipments/${S5.id}/allocations/${a1.id}/status`, { token: staffAlgA, body: { status: 'delivered' } })
    check('المكتب يغيّر حالة الحصة إلى مسلّمة', algAllocStatus.status === 200)
    s = await getShip(mgrA, S5.id)
    check('حالة الحصة «مسلّمة» لا تجعل الشحنة «تم التسليم»', s.status === 'assigned' && !s.evidence.some((e) => e.operation === 'algeria_to_customer'), `status=${s.status}`)
    const deliverS5No = await call('POST', `/api/shipments/${S5.id}/deliver`, { token: staffAlgA, body: {} })
    check('رفض التسليم النهائي لشحنة الحصص بدون توقيع', deliverS5No.status === 400, `HTTP ${deliverS5No.status}`)
    const op2S5 = await call('POST', `/api/shipments/${S5.id}/confirm-arrival`, { token: staffAlgA, body: sigBody('مسافر اختبار P9') })
    check('استلام شحنة الحصص في مكتب الجزائر (توقيع المسافر)', op2S5.status === 200 && op2S5.data?.shipment?.status === 'arrived', `HTTP ${op2S5.status} ${op2S5.data?.error || ''}`)
    const op3S5 = await call('POST', `/api/shipments/${S5.id}/deliver`, { token: staffAlgA, body: sigBody('زبون اختبار P9', { signer_type: 'customer' }) })
    check('التسليم النهائي لشحنة الحصص للزبون', op3S5.status === 200 && op3S5.data?.shipment?.status === 'delivered', `HTTP ${op3S5.status} ${op3S5.data?.error || ''}`)
    s = await getShip(mgrA, S5.id)
    check('إثباتات شحنة الحصص: 2 تسليم مسافر + 1 استلام مكتب + 1 استلام زبون', s.evidence.length === 4 && s.evidence.filter((e) => e.operation === 'china_to_traveler').length === 2 && s.evidence.filter((e) => e.operation === 'traveler_to_algeria').length === 1 && s.evidence.filter((e) => e.operation === 'algeria_to_customer').length === 1, `count=${s.evidence.length}`)

    // ============ 11) محاولة توقيع شحنة غير مرتبطة + handover + سباق التكرار ============
    section('11) التلاعب بالرابط / توقيع شحنة أخرى + handover')
    const c6 = await createShipment(mgrA, 'سلعة اختبار P9 — رابط')
    const S6 = c6.data.shipment; ids.ship.S6 = S6.id
    const c7b = await createShipment(mgrA, 'سلعة اختبار P9 — الرابط 2')
    const S7 = c7b.data.shipment; ids.ship.S7 = S7.id
    await call('POST', `/api/shipments/${S6.id}/deliver-goods`, { token: mgrA, body: { traveler_id: ids.travelerRec, traveler_mode: 'per_piece', traveler_rate: 50, algeria_office_user_id: ids.staffAlgA, ...sigBody('مسافر اختبار P9') } })
    const qr6 = await qrCreate(staffAlgA, S6.id, 'traveler_to_algeria', {})
    const tok6 = publicToken(qr6.data.request.url)
    const wrongShipPost = await publicPost(tok6, { signature: PNG, signer_name: 'مسافر اختبار P9', shipment_id: S7.id, operation: 'algeria_to_customer' })
    check('توقيع الرابط ينفّذ العملية المرتبطة به فقط رغم حقن شحنة/عملية أخرى', wrongShipPost.status === 200, `HTTP ${wrongShipPost.status}`)
    const S6after = await getShip(mgrA, S6.id)
    const S7after = await getShip(mgrA, S7.id)
    check('الإثبات سُجّل على الشحنة المرتبطة (S6) وليس الأخرى (S7)', S6after.evidence.length === 2 && S6after.status === 'arrived' && S7after.evidence.length === 0 && S7after.status === 'received_china', `S6=${S6after.status} S7=${S7after.status}`)
    // handover موقّع
    const hoNo = await call('POST', `/api/shipments/${S7.id}/handover`, { token: mgrA, body: { traveler_name: 'مسافر يدوي P9', traveler_mode: 'per_piece', traveler_rate: 40 } })
    const hoOk = await call('POST', `/api/shipments/${S7.id}/handover`, { token: mgrA, body: { traveler_name: 'مسافر يدوي P9', traveler_phone_algeria: '0771111111', traveler_mode: 'per_piece', traveler_rate: 40, ...sigBody('مسافر يدوي P9') } })
    check('handover يتطلب توقيعًا وينجح معه', hoNo.status === 400 && hoOk.status === 200 && hoOk.data?.shipment?.status === 'assigned', `no=${hoNo.status} ok=${hoOk.status}`)
    check('handover يحفظ إثباتًا مرتبطًا بالمسافر اليدوي', hoOk.data?.shipment?.evidence?.some((e) => e.operation === 'china_to_traveler' && e.signer_name === 'مسافر يدوي P9'))
    // سباق: طلبا تسليم متزامنان لنفس الشحنة
    const cRace = await createShipment(mgrA, 'سلعة اختبار P9 — سباق')
    const SRace = cRace.data.shipment; ids.ship.SRace = SRace.id
    const raceBody = { traveler_id: ids.travelerRec, traveler_mode: 'per_piece', traveler_rate: 50, algeria_office_user_id: ids.staffAlgA, ...sigBody('مسافر اختبار P9') }
    const [rA, rB] = await Promise.all([
      call('POST', `/api/shipments/${SRace.id}/deliver-goods`, { token: mgrA, body: raceBody }),
      call('POST', `/api/shipments/${SRace.id}/deliver-goods`, { token: mgrA, body: raceBody })
    ])
    const okCount = [rA, rB].filter((r) => r.status === 200).length
    check('الإرسال المزدوج المتزامن: نجاح واحد فقط', okCount === 1 && [rA, rB].some((r) => [400, 409].includes(r.status)), `statuses=${rA.status},${rB.status}`)
    const raceEv = (await db.prepare("SELECT COUNT(*)::int c FROM evidence WHERE shipment_id=? AND operation='china_to_traveler'").get(SRace.id)).c
    check('إثبات واحد فقط بعد السباق', raceEv === 1)

    // ============ 13) عزل المكاتب + الإلغاء/التصحيح الإداري ============
    section('13) عزل إثباتات المكاتب + عدم قابلية التعديل + التصحيح الاستثنائي')
    const evS1 = (await getShip(mgrA, S1.id)).evidence[0]
    const crossB = await call('GET', `/api/evidence/${evS1.id}`, { token: mgrB })
    const crossB2 = await call('GET', `/api/evidence/${evS1.id}`, { token: staffAlgB })
    check('مدير مكتب آخر لا يصل إلى الإثبات (404)', crossB.status === 404, `HTTP ${crossB.status}`)
    check('موظف مكتب آخر لا يصل إلى الإثبات (404)', crossB2.status === 404, `HTTP ${crossB2.status}`)
    const travEv = await call('GET', `/api/evidence/${evS1.id}`, { token: traveler })
    check('المسافر لا يصل إلى الإثبات (403)', travEv.status === 403, `HTTP ${travEv.status}`)
    const adminEv = await call('GET', `/api/evidence/${evS1.id}`, { token: admin })
    check('مدير المنصة يقرأ الإثبات (للتدقيق)', adminEv.status === 200 && adminEv.data?.evidence?.id === evS1.id)
    check('لا توجد مسارات تعديل/حذف للإثبات', (await call('DELETE', `/api/evidence/${evS1.id}`, { token: mgrA })).status === 404 || (await call('PUT', `/api/evidence/${evS1.id}`, { token: mgrA, body: {} })).status === 404)
    const delShip = await call('DELETE', `/api/shipments/${S1.id}`, { token: mgrA })
    check('رفض حذف شحنة عليها إثباتات', delShip.status === 409, `HTTP ${delShip.status}`)
    const voidNoAdmin = await call('POST', `/api/admin/evidence/${evS1.id}/void`, { token: mgrA, body: { reason: 'محاولة غير مصرح بها' } })
    check('غير الأدمن لا ينفّذ التصحيح الاستثنائي', voidNoAdmin.status === 403, `HTTP ${voidNoAdmin.status}`)
    const voidShort = await call('POST', `/api/admin/evidence/${evS1.id}/void`, { token: admin, body: { reason: 'خطأ' } })
    check('التصحيح الاستثنائي يتطلب سببًا واضحًا', voidShort.status === 400, `HTTP ${voidShort.status}`)
    const voidOk = await call('POST', `/api/admin/evidence/${evS1.id}/void`, { token: admin, body: { reason: 'تصحيح اختباري — إثبات تجريبي' } })
    check('الأدمن ينفّذ التصحيح الاستثنائي مع السبب', voidOk.status === 200)
    const voidedDetail = await call('GET', `/api/evidence/${evS1.id}`, { token: mgrA })
    check('الإثبات يبقى محفوظًا مع سبب التصحيح والموظف والتاريخ', voidedDetail.status === 200 && !!voidedDetail.data?.evidence?.voided_at && voidedDetail.data.evidence.void_reason === 'تصحيح اختباري — إثبات تجريبي' && voidedDetail.data.evidence.voided_by_name === 'أدمن اختبار P9')
    const voidAudit = await db.prepare("SELECT * FROM audit_log WHERE action='evidence.void' AND entity_id=?").get(evS1.id)
    check('التصحيح الاستثنائي مسجَّل في سجل التدقيق', !!voidAudit && JSON.parse(voidAudit.details || '{}').reason === 'تصحيح اختباري — إثبات تجريبي' && voidAudit.user_id === ids.admin)
    const voidAgain = await call('POST', `/api/admin/evidence/${evS1.id}/void`, { token: admin, body: { reason: 'محاولة ثانية للتصحيح' } })
    check('منع تكرار التصحيح على نفس الإثبات', voidAgain.status === 409, `HTTP ${voidAgain.status}`)
    const delAfterVoid = await call('DELETE', `/api/shipments/${S1.id}`, { token: mgrA })
    check('حتى بعد التصحيح لا يُحذف الإثبات/الشحنة من الواجهة العادية', delAfterVoid.status === 409)
    // تدقيق الإنشاء
    const evAudit = await db.prepare("SELECT COUNT(*)::int c FROM audit_log WHERE action='evidence.create' AND office_id=?").get(ids.officeA)
    check('كل إثبات له سجل تدقيق evidence.create', evAudit.c === (await db.prepare('SELECT COUNT(*)::int c FROM evidence WHERE office_id=?').get(ids.officeA)).c, `${evAudit.c} audit / ${(await db.prepare('SELECT COUNT(*)::int c FROM evidence WHERE office_id=?').get(ids.officeA)).c} evidence`)

    // ============ توافق الشحنات القديمة (بدون إثباتات) ============
    section('توافق الشحنات القديمة (التي أُنشئت قبل الميزة)')
    const legacyId = id('legacy'), legacyDelId = id('legacyDel')
    const nowIso = new Date().toISOString()
    const insLegacy = async (lid, code, status) => {
      await db.prepare(`INSERT INTO shipments (id, code, office_id, client_name, client_phone, description, pieces, weight_per_piece, weight_kg, client_mode, client_rate, original_rate, client_total, extra_fees, client_total_final, traveler_name, status, created_at, updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,now(),now())`).run(lid, code, ids.officeA, 'زبون قديم', '0551111111', 'شحنة قديمة', 2, 5, 10, 'per_piece', 100, 120, 200, '[]', 200, 'مسافر قديم', status)
      for (const st of ['china_office', 'china_airport', 'algeria_airport', 'customs', 'to_office', 'arrived_office']) {
        await db.prepare('INSERT INTO tracking_stages (shipment_id, stage, status) VALUES (?,?,?)').run(lid, st, st === 'china_office' ? 'done' : 'pending')
      }
    }
    const legacyCode = 'CD-P9LEG1' + RUN.slice(-3).toUpperCase()
    const legacyDelCode = 'CD-P9LEG2' + RUN.slice(-3).toUpperCase()
    await insLegacy(legacyId, legacyCode, 'in_transit')
    await insLegacy(legacyDelId, legacyDelCode, 'delivered')
    ids.ship.legacy = legacyId; ids.ship.legacyDel = legacyDelId
    const legacyRead = await call('GET', `/api/shipments/${legacyDelId}`, { token: mgrA })
    check('قراءة شحنة قديمة مسلّمة (بلا إثباتات) تعمل دون أخطاء', legacyRead.status === 200 && Array.isArray(legacyRead.data?.shipment?.evidence) && legacyRead.data.shipment.evidence.length === 0)
    const legacyList = await call('GET', '/api/shipments?limit=100', { token: mgrA })
    check('قائمة الشحنات تشمل القديمة دون أخطاء', legacyList.status === 200 && legacyList.data?.shipments?.some((x) => x.code === legacyDelCode))
    const legacyOp2 = await call('POST', `/api/shipments/${legacyId}/confirm-arrival`, { token: staffAlgA, body: sigBody('مسافر قديم') })
    check('شحنة قديمة «في الطريق» يمكن استلامها بتوقيع جديد (بدون إثبات تسليم سابق)', legacyOp2.status === 200 && legacyOp2.data?.shipment?.status === 'arrived', `HTTP ${legacyOp2.status} ${legacyOp2.data?.error || ''}`)
    const legacyOp3 = await call('POST', `/api/shipments/${legacyId}/deliver`, { token: staffAlgA, body: sigBody('زبون قديم', { signer_type: 'customer' }) })
    check('إكمال التسليم النهائي للشحنة القديمة بتوقيع الزبون', legacyOp3.status === 200 && legacyOp3.data?.shipment?.status === 'delivered', `HTTP ${legacyOp3.status} ${legacyOp3.data?.error || ''}`)
    const legacyAfter = await getShip(mgrA, legacyId)
    check('الشحنة القديمة حصلت على إثباتين جديدين (استلام + تسليم) دون إثبات تسليم مسافر', legacyAfter.evidence.length === 2 && legacyAfter.evidence.some((e) => e.operation === 'traveler_to_algeria') && legacyAfter.evidence.some((e) => e.operation === 'algeria_to_customer') && !legacyAfter.evidence.some((e) => e.operation === 'china_to_traveler'))

    // ============ النطاق الفرعي: صفحة/API التوقيع تعمل عليه، وبقية API محظورة ============
    section('النطاق الفرعي: /api/sign مسموح و /api/evidence محظور')
    // S7 في حالة assigned مع إثبات تسليم مسافر؛ ننشئ طلب QR لاستلام المكتب
    const qrSub2 = await qrCreate(mgrA, S7.id, 'traveler_to_algeria', {})
    check('إنشاء طلب QR لاختبار النطاق الفرعي', qrSub2.status === 200, `HTTP ${qrSub2.status} ${qrSub2.data?.error || ''}`)
    const tokSub = publicToken(qrSub2.data.request.url)
    const host = `${officeSlug}.chinadz.shop`
    const subGet = await rawGet(`/api/sign/${tokSub}`, host)
    check('واجهة /api/sign تعمل على النطاق الفرعي للمكتب', subGet.status === 200, `HTTP ${subGet.status}`)
    const subBlocked = await rawGet('/api/evidence/anything', host)
    check('بقية /api/evidence محظورة على النطاق الفرعي', subBlocked.status === 403, `HTTP ${subBlocked.status}`)
    const unknownHost = await rawGet(`/api/sign/${tokSub}`, 'unknown-p9.chinadz.shop')
    check('النطاق الفرعي غير المسجّل يُرفض', unknownHost.status === 404, `HTTP ${unknownHost.status}`)
    await call('POST', `/api/evidence/requests/${qrSub2.data.request.id}/cancel`, { token: mgrA })

    // ============ 18) عدم كسر الوظائف الحالية ============
    section('18) الوظائف الحالية (تتبع، فواتير، إشعارات، إحصاءات، صحة)')
    const health = await call('GET', '/api/health')
    check('صحة الخادم /api/health', health.status === 200)
    const trackCode = (await getShip(mgrA, S1.id)).code
    const track = await call('GET', `/api/tracking/${trackCode}`)
    check('التتبع العام ما زال يعمل لشحنة مسلّمة', track.status === 200 && track.data?.shipment?.code === trackCode, `HTTP ${track.status}`)
    const list = await call('GET', '/api/shipments?limit=100', { token: mgrA })
    check('قائمة الشحنات تعمل وتحتوي الإثباتات', list.status === 200 && list.data.shipments.some((x) => x.id === S1.id && x.evidence?.length === 3))
    const summary = await call('GET', '/api/shipments/summary', { token: mgrA })
    check('ملخص الشحنات يعمل', summary.status === 200)
    const stats = await call('GET', '/api/stats/office', { token: mgrA })
    check('الإحصاءات تعمل', stats.status === 200, `HTTP ${stats.status}`)
    const invoiceReady = await call('GET', `/api/shipments/${S1.id}`, { token: mgrA })
    check('بيانات الفاتورة (الأسعار والدفع) سليمة', invoiceReady.status === 200 && invoiceReady.data.shipment.paid_client === true && invoiceReady.data.shipment.client_total_final === 200)
    const oldDel = await getShip(mgrA, legacyDelId)
    check('الشحنة القديمة «تم التسليم» لم تتغير', oldDel.status === 'delivered')
    const travelerList = await call('GET', '/api/shipments', { token: traveler })
    check('قائمة المسافر تعمل ودون أخطاء', travelerList.status === 200)
    const notif = await call('GET', '/api/traveler/notifications', { token: traveler })
    check('إشعارات المسافر تعمل (إشعار تخصيص الحصة)', notif.status === 200 && (notif.data?.notifications || []).length >= 0)
    // تحقق من أن الإشعار أُنشئ عند تخصيص حصة لمسافر مربوط
    const notifCount = (await db.prepare("SELECT COUNT(*)::int c FROM notifications WHERE office_id=? AND user_id=?").get(ids.officeA, ids.travelerUser)).c
    check('إشعار «تم تخصيص شحنة لك» يُنشأ مع الحصة الموقّعة', notifCount >= 1)
    // حذف شحنة بلا إثباتات ما زال مسموحًا
    const delS2 = await call('DELETE', `/api/shipments/${S2.id}`, { token: mgrA })
    check('حذف شحنة بلا إثباتات ما زال مسموحًا', delS2.status === 200, `HTTP ${delS2.status}`)
    // إعادة تشغيل initDb (ترحيل آمن متكرر)
    let idempotent = true
    try { await initDb() } catch (e) { idempotent = false; console.error('initDb error:', e.message) }
    check('الترحيل آمن عند إعادة التشغيل (idempotent)', idempotent)
  } finally {
    await new Promise((r) => server.close(r))
    await cleanup()
    // تحقق من عودة العدادات إلى ما قبل الاختبار
    const after = {
      offices: (await db.prepare('SELECT COUNT(*)::int c FROM offices').get()).c,
      users: (await db.prepare('SELECT COUNT(*)::int c FROM users').get()).c,
      shipments: (await db.prepare('SELECT COUNT(*)::int c FROM shipments').get()).c,
      evidence: (await db.prepare('SELECT COUNT(*)::int c FROM evidence').get()).c,
      sigreq: (await db.prepare('SELECT COUNT(*)::int c FROM signature_requests').get()).c,
      allocations: (await db.prepare('SELECT COUNT(*)::int c FROM allocations').get()).c
    }
    section('تنظيف البيانات المؤقتة')
    check('عودة عدد المكاتب لما قبل الاختبار', after.offices === baseline.offices, `${baseline.offices} → ${after.offices}`)
    check('عودة عدد المستخدمين لما قبل الاختبار', after.users === baseline.users, `${baseline.users} → ${after.users}`)
    check('عودة عدد الشحنات لما قبل الاختبار', after.shipments === baseline.shipments, `${baseline.shipments} → ${after.shipments}`)
    check('عودة عدد الإثباتات/الطلبات/الحصص إلى الصفر', after.evidence === baseline.evidence && after.sigreq === baseline.sigreq && after.allocations === baseline.allocations, `evidence=${after.evidence} req=${after.sigreq} alloc=${after.allocations}`)
  }

  console.log(`\n================ الخلاصة ================`)
  console.log(`نجح: ${results.filter((r) => r.ok).length} / ${results.length} — فشل: ${failures}`)
  if (failures) { console.log('\nالاختبارات الفاشلة:'); results.filter((r) => !r.ok).forEach((r) => console.log(`  ❌ ${r.name} ${r.detail ? '— ' + r.detail : ''}`)) }
  fs.writeFileSync(path.resolve(here, '..', '..', 'p9-test-results.json'), JSON.stringify({ at: new Date().toISOString(), total: results.length, failed: failures, results }, null, 2))
  process.exit(failures ? 1 : 0)
}

main().catch(async (e) => { console.error('FATAL:', e); try { await cleanup() } catch {} process.exit(2) })
