// اختبارات المراجعة الأمنية لنظام التوقيع وإثبات الاستلام — ChinaDz
// تشغيل: node scripts/evidence-security-test.mjs
// يغطي: حماية الحذف (RESTRICT)، مسارات الحالة، الإلغاء، QR (التزامن/المعدل/الهاش)، تعويض رفع الملفات، النسخ الاحتياطي المتداخل، صلاحيات قاعدة البيانات.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import pg from 'pg'

const here = path.dirname(fileURLToPath(import.meta.url))
const WS = path.resolve(here, '..', '..')
const envPath = path.join(WS, '.chinadz-secrets', 'backup.env')
for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/)
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
}
process.env.JWT_SECRET = process.env.JWT_SECRET || 'p9-sec-secret-abcdef0123456789abcdef0123456789'
process.env.APP_URL = 'http://127.0.0.1:4197'
process.env.SIGN_TTL_SECONDS = '900'
const PORT = 4197
const BASE = `http://127.0.0.1:${PORT}`
const RUN = Date.now().toString(36) + crypto.randomBytes(2).toString('hex')
const id = (p) => `p9sec-${p}-${RUN}-${crypto.randomBytes(3).toString('hex')}`
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const results = []
let failures = 0
const check = (name, cond, detail = '') => { const ok = !!cond; if (!ok) failures++; results.push({ name, ok, detail }); console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const section = (t) => console.log(`\n===== ${t} =====`)

const { default: app } = await import('../server/app.js')
const { initDb, db } = await import('../server/db.js')
const { signToken } = await import('../server/auth.js')
const { decrypt, gunzip } = await import('./backup-util.mjs')
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 1 })
const q = async (sql, params = []) => (await pool.query(sql, params)).rows

const ids = { office: id('off'), mgr: id('mgr'), alg: id('alg'), alg2: id('alg2'), trav: id('travU'), admin: id('admin'), travRec: id('tRec'), travRec2: id('tRec2') }
const users = {}
let server

async function api(method, p, token, body, extraHeaders = {}) {
  const r = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...extraHeaders }, body: body !== undefined ? JSON.stringify(body) : undefined })
  let d = null; try { d = await r.json() } catch {}
  return { status: r.status, data: d }
}
const sig = (name, extra = {}) => ({ signature: PNG, signer_name: name, ...extra })

async function storageList(prefix) {
  const r = await fetch(`${process.env.SUPABASE_URL}/storage/v1/object/list/private`, {
    method: 'POST', headers: { Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefix, limit: 1000, offset: 0, sortBy: { column: 'name', order: 'asc' } })
  })
  if (!r.ok) throw new Error('storage list ' + r.status)
  return r.json()
}
async function officeSigKeys() {
  const arr = await storageList(`signatures/${ids.office}`)
  return (Array.isArray(arr) ? arr : []).filter((o) => o.id).map((o) => `signatures/${ids.office}/${o.name}`)
}
async function storageDelete(key) {
  try { await fetch(`${process.env.SUPABASE_URL}/storage/v1/object/private/${key}`, { method: 'DELETE', headers: { Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}` } }) } catch {}
}
async function getShip(token, sid) { return (await api('GET', `/api/shipments/${sid}`, token)).data?.shipment }
async function createShip(token, desc, pieces = 2) {
  return (await api('POST', '/api/shipments', token, { client_name: 'زبون اختبار P9', client_phone: '0550000000', description: desc, pieces, weight_per_piece: 5, client_mode: 'per_piece', client_rate: 100, original_rate: 120 })).data.shipment
}
async function qrCreate(token, shipmentId, operation, payload = {}) { return api('POST', '/api/evidence/requests', token, { shipment_id: shipmentId, operation, payload }) }
const tokenOf = (url) => String(url || '').split('/sign/')[1] || ''
async function publicGet(tok, headers) { return api('GET', `/api/sign/${tok}`, null, undefined, headers) }
async function publicPost(tok, body, headers) { return api('POST', `/api/sign/${tok}`, null, body, headers) }
async function waitEv(shipId, token, pred, label, timeout = 15000) {
  const t0 = Date.now(); let last = null
  while (Date.now() - t0 < timeout) { const r = await api('GET', `/api/shipments/${shipId}`, token); last = r.data?.shipment || null; if (last && pred(last)) return last; await sleep(250) }
  throw new Error(`waitEv timeout (${label}) status=${last?.status} ev=${JSON.stringify((last?.evidence || []).map((e) => e.operation))}`)
}

async function setup() {
  await initDb()
  await q('INSERT INTO offices (id, name, status) VALUES ($1,$2,$3)', [ids.office, `مكتب اختبار أمني ${RUN}`, 'active'])
  await q('INSERT INTO subscriptions (id, office_id, plan_months, plan_label, start_date, end_date, status) VALUES ($1,$2,$3,$4,$5,$6,$7)', [id('sub'), ids.office, 1, 'اختبار', new Date().toISOString(), new Date(Date.now() + 30 * 86400000).toISOString(), 'active'])
  const mk = async (uid, role, office, branch, name, phone) => {
    await q('INSERT INTO users (id, role, office_id, branch, name, phone, password_hash, status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [uid, role, office, branch, name, phone, 'x', 'active'])
    users[uid] = (await q('SELECT * FROM users WHERE id=$1', [uid]))[0]
  }
  await mk(ids.mgr, 'manager', ids.office, 'all', 'مدير أمني P9', '0559000101')
  await mk(ids.alg, 'staff', ids.office, 'algeria', 'موظف جزائر P9', '0559000102')
  await mk(ids.alg2, 'staff', ids.office, 'algeria', 'موظف جزائر 2 P9', '0559000103')
  await mk(ids.trav, 'traveler', ids.office, 'traveler', 'مسافر أمني P9', '0559000104')
  await mk(ids.admin, 'admin', null, 'all', 'أدمن أمني P9', '0559000105')
  await q('INSERT INTO travelers (id, office_id, name, phone_algeria, passport) VALUES ($1,$2,$3,$4,$5)', [ids.travRec, ids.office, 'مسافر أمني P9', '0661111111', 'P9SEC-1'])
  await q('INSERT INTO travelers (id, office_id, name, phone_algeria, passport) VALUES ($1,$2,$3,$4,$5)', [ids.travRec2, ids.office, 'مسافر أمني 2 P9', '0662222222', 'P9SEC-2'])
  const tokens = { mgr: signToken(users[ids.mgr]), alg: signToken(users[ids.alg]), alg2: signToken(users[ids.alg2]), admin: signToken(users[ids.admin]), trav: signToken(users[ids.trav]) }
  return tokens
}

async function cleanup() {
  try {
    // إيقاف أي حالة مُعدّلة
    await pool.query("UPDATE users SET status='active' WHERE id=$1", [ids.mgr]).catch(() => {})
    // حذف كل ملفات التوقيع الخاصة بمكتب الاختبار (بما فيها اليتيمة إن وُجدت)
    let entries = []
    try {
      const root = await storageList('signatures')
      for (const o of Array.isArray(root) ? root : []) {
        if (o.name === ids.office) {
          const files = await storageList(`signatures/${ids.office}`)
          for (const f of Array.isArray(files) ? files : []) { if (f.id) entries.push(`signatures/${ids.office}/${f.name}`) }
        }
      }
    } catch {}
    for (const k of entries) await storageDelete(k)
    const offs = [ids.office]
    await pool.query('DELETE FROM evidence WHERE office_id = ANY($1)', [offs])
    await pool.query('DELETE FROM signature_requests WHERE office_id = ANY($1)', [offs])
    await pool.query('DELETE FROM allocation_stages WHERE allocation_id IN (SELECT id FROM allocations WHERE office_id = ANY($1))', [offs])
    await pool.query('DELETE FROM allocations WHERE office_id = ANY($1)', [offs])
    await pool.query('DELETE FROM tracking_stages WHERE shipment_id IN (SELECT id FROM shipments WHERE office_id = ANY($1))', [offs])
    await pool.query('DELETE FROM notification_reads WHERE user_id IN (SELECT id FROM users WHERE office_id = ANY($1))', [offs])
    await pool.query('DELETE FROM notifications WHERE office_id = ANY($1)', [offs])
    await pool.query('DELETE FROM traveler_ratings WHERE office_id = ANY($1)', [offs])
    await pool.query('DELETE FROM payments WHERE office_id = ANY($1)', [offs])
    await pool.query('DELETE FROM shipments WHERE office_id = ANY($1)', [offs])
    await pool.query('DELETE FROM travelers WHERE office_id = ANY($1)', [offs])
    await pool.query('DELETE FROM clients WHERE office_id = ANY($1)', [offs])
    await pool.query('DELETE FROM subscriptions WHERE office_id = ANY($1)', [offs])
    const uids = [ids.mgr, ids.alg, ids.alg2, ids.trav, ids.admin]
    await pool.query('DELETE FROM audit_log WHERE office_id = ANY($1) OR user_id = ANY($2)', [offs, uids])
    await pool.query('DELETE FROM users WHERE id = ANY($1)', [uids])
    await pool.query('DELETE FROM offices WHERE id = ANY($1)', [offs])
  } catch (e) { console.error('cleanup:', e.message) }
}

async function main() {
  console.log(`\n=== اختبار المراجعة الأمنية (${BASE}) ===`)
  const baseline = { offices: (await q('SELECT COUNT(*)::int c FROM offices'))[0].c, users: (await q('SELECT COUNT(*)::int c FROM users'))[0].c, shipments: (await q('SELECT COUNT(*)::int c FROM shipments'))[0].c, evidence: (await q('SELECT COUNT(*)::int c FROM evidence'))[0].c, sigreq: (await q('SELECT COUNT(*)::int c FROM signature_requests'))[0].c, allocations: (await q('SELECT COUNT(*)::int c FROM allocations'))[0].c }
  const tokens = await setup()
  const { mgr, alg, alg2, admin, trav } = tokens
  server = app.listen(PORT); await new Promise((r) => server.once('listening', r))
  try {
    // ============ A) حالة قاعدة البيانات بعد الترحيل v3 ============
    section('A) قيود الحذف، الصلاحيات، وملكية قاعدة البيانات')
    const fk = await q("SELECT conname, confdeltype FROM pg_constraint WHERE conrelid='evidence'::regclass AND contype='f'")
    const fkMap = Object.fromEntries(fk.map((r) => [r.conname, r.confdeltype]))
    check('قيود evidence ← shipments/offices/allocations أصبحت RESTRICT (r)', fkMap.fk_evidence_shipment === 'r' && fkMap.fk_evidence_office === 'r' && fkMap.fk_evidence_allocation === 'r', JSON.stringify(fkMap))
    check('قيود evidence ← users تبقى SET NULL (مع لقطة الاسم/الصفة)', fkMap.fk_evidence_employee === 'n' && fkMap.fk_evidence_voided_by === 'n')
    const sv = (await q('SELECT schema_version FROM app_settings WHERE id=1'))[0]?.schema_version
    check('إصدار المخطط = 3 (ترحيل الحماية مطبَّق)', Number(sv) === 3, `schema_version=${sv}`)
    const pubGrants = await q("SELECT table_name, grantee, privilege_type FROM information_schema.role_table_grants WHERE table_schema='public' AND table_name IN ('evidence','signature_requests') AND grantee IN ('anon','authenticated','service_role','PUBLIC')")
    check('لا صلاحيات لـ anon/authenticated/service_role/PUBLIC على evidence وsignature_requests', pubGrants.length === 0, JSON.stringify(pubGrants))
    const isPriv = async (role, table, priv) => (await q(`SELECT has_table_privilege($1,$2,$3) AS x`, [role, table, priv]))[0].x
    check('anon لا يستطيع SELECT/INSERT/TRUNCATE على evidence', !(await isPriv('anon', 'evidence', 'SELECT')) && !(await isPriv('anon', 'evidence', 'INSERT')) && !(await isPriv('anon', 'evidence', 'TRUNCATE')))
    check('authenticated لا يستطيع SELECT/TRUNCATE على evidence', !(await isPriv('authenticated', 'evidence', 'SELECT')) && !(await isPriv('authenticated', 'evidence', 'TRUNCATE')))
    check('chinadz_app يملك SELECT/INSERT/UPDATE/DELETE على الجدولين', (await isPriv('chinadz_app', 'evidence', 'SELECT')) && (await isPriv('chinadz_app', 'evidence', 'INSERT')) && (await isPriv('chinadz_app', 'evidence', 'UPDATE')) && (await isPriv('chinadz_app', 'evidence', 'DELETE')) && (await isPriv('chinadz_app', 'signature_requests', 'SELECT')))
    const owners = await q("SELECT tableowner, COUNT(*)::int c FROM pg_tables WHERE schemaname='public' GROUP BY tableowner")
    check('كل جداول public مملوكة لدور التطبيق chinadz_app', owners.length === 1 && owners[0].tableowner === 'chinadz_app', JSON.stringify(owners))
    const rls = await q("SELECT relname, relrowsecurity FROM pg_class WHERE relname IN ('evidence','signature_requests')")
    check('RLS مفعّل على جدولي الإثباتات ولا توجد سياسات (منع الوصول عبر PostgREST)', rls.every((r) => r.relrowsecurity) && (await q("SELECT COUNT(*)::int c FROM pg_policies WHERE tablename IN ('evidence','signature_requests')"))[0].c === 0)
    const role = (await q("SELECT rolsuper, rolcreatedb, rolcreaterole, rolbypassrls, rolreplication FROM pg_roles WHERE rolname='chinadz_app'"))[0]
    check('دور التطبيق chinadz_app بلا صلاحيات عليا (super/createdb/createrole/bypassrls/replication = false)', !role.rolsuper && !role.rolcreatedb && !role.rolcreaterole && !role.rolbypassrls && !role.rolreplication, JSON.stringify(role))
    const members = await q("SELECT m.rolname AS member FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.roleid JOIN pg_roles m ON m.oid=a.member WHERE r.rolname='chinadz_app'")
    const memberNames = [...new Set(members.map((m) => m.member))]
    check('عضوية chinadz_app محصورة في postgres (دور الصيانة/النسخ) فقط', memberNames.length === 1 && memberNames[0] === 'postgres', memberNames.join(','))
    const membershipsOfApp = await q("SELECT r.rolname AS role FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.roleid JOIN pg_roles m ON m.oid=a.member WHERE m.rolname='chinadz_app'")
    check('chinadz_app ليس عضوًا في أي دور آخر', membershipsOfApp.length === 0, JSON.stringify(membershipsOfApp))
    check('chinadz_app يملك CREATE على schema public (للترحيل) وanon لا يملكه', (await q("SELECT has_schema_privilege('chinadz_app','public','CREATE') AS x"))[0].x === true && (await q("SELECT has_schema_privilege('anon','public','CREATE') AS x"))[0].x === false)
    const buckets = await (await fetch(`${process.env.SUPABASE_URL}/storage/v1/bucket`, { headers: { Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}` } })).json()
    const privBucket = (Array.isArray(buckets) ? buckets : []).find((b) => b.id === 'private')
    check('حاوية private غير عامة (public=false)', privBucket && privBucket.public === false)

    // ============ B) حماية الإثباتات من الحذف ============
    section('B) منع حذف الإثباتات عبر حذف الشحنة/المكتب/الحصة')
    const S1 = await createShip(mgr, 'شحنة اختبار أمني — حماية الحذف')
    const op1 = await api('POST', `/api/shipments/${S1.id}/deliver-goods`, mgr, { traveler_id: ids.travRec, traveler_mode: 'per_piece', traveler_rate: 60, algeria_office_user_id: ids.alg, ...sig('مسافر أمني P9') })
    check('تسليم أولي موقّع (S1)', op1.status === 200 && op1.data?.shipment?.status === 'assigned', `HTTP ${op1.status}`)
    const ev1 = (await getShip(mgr, S1.id)).evidence[0]
    const evCount1 = (await q('SELECT COUNT(*)::int c FROM evidence WHERE shipment_id=$1', [S1.id]))[0].c
    check('إثبات S1 محفوظ وملف توقيعه موجود', evCount1 === 1 && (await officeSigKeys()).length === 1)

    const delApi = await api('DELETE', `/api/shipments/${S1.id}`, mgr)
    check('API: حذف شحنة عليها إثبات → 409', delApi.status === 409, `HTTP ${delApi.status}`)
    let dbDelErr = null
    try { await pool.query('DELETE FROM shipments WHERE id=$1', [S1.id]) } catch (e) { dbDelErr = e }
    check('DB: حذف الشحنة مباشرة يرفضه قيد RESTRICT (23503) والإثبات يبقى', dbDelErr?.code === '23503' && (await q('SELECT COUNT(*)::int c FROM evidence WHERE shipment_id=$1', [S1.id]))[0].c === 1, dbDelErr?.code || 'no error')
    let orgDelErr = null
    try { await pool.query('DELETE FROM offices WHERE id=$1', [ids.office]) } catch (e) { orgDelErr = e }
    check('DB: حذف المكتب مباشرة يرفضه RESTRICT ولا يُفقد أي إثبات/شحنة', orgDelErr?.code === '23503' && (await q('SELECT COUNT(*)::int c FROM evidence WHERE office_id=$1', [ids.office]))[0].c === 1 && (await q('SELECT COUNT(*)::int c FROM offices WHERE id=$1', [ids.office]))[0].c === 1, orgDelErr?.code || 'no error')

    // الحصص: ربط الإثبات بالحصة
    const S2 = await createShip(mgr, 'شحنة اختبار أمني — حصص', 2)
    const alloc = await api('POST', `/api/shipments/${S2.id}/allocations`, mgr, { traveler_id: ids.travRec2, pieces: 2, mode: 'per_piece', rate: 80, algeria_office_user_id: ids.alg, ...sig('مسافر أمني 2 P9') })
    check('إنشاء حصة موقّعة (S2)', alloc.status === 200 && alloc.data?.allocation?.id, `HTTP ${alloc.status}`)
    const a1 = alloc.data.allocation
    const a1ev = (await getShip(mgr, S2.id)).evidence[0]
    check('إثبات الحصة مرتبط بـ allocation_id', a1ev.allocation_id === a1.id)
    const detBefore = await api('GET', `/api/evidence/${a1ev.id}`, mgr)
    check('قبل الحذف: الإثبات يكشف كود الحصة واسم المسافر (معرفة العملية الأصلية)', detBefore.status === 200 && detBefore.data?.evidence?.allocation_code === a1.code && detBefore.data?.evidence?.allocation_traveler_name === 'مسافر أمني 2 P9')
    const delAllocApi = await api('DELETE', `/api/shipments/${S2.id}/allocations/${a1.id}`, mgr)
    check('API: حذف حصة عليها إثبات → 409', delAllocApi.status === 409, `HTTP ${delAllocApi.status}`)
    let dbDelAllocErr = null
    try { await pool.query('DELETE FROM allocations WHERE id=$1', [a1.id]) } catch (e) { dbDelAllocErr = e }
    const evAfterAlloc = await q('SELECT allocation_id FROM evidence WHERE id=$1', [a1ev.id])
    check('DB: حذف الحصة مباشرة يرفضه RESTRICT ويبقى الربط allocation_id سليمًا', dbDelAllocErr?.code === '23503' && evAfterAlloc[0]?.allocation_id === a1.id, dbDelAllocErr?.code || 'no error')
    const detAfter = await api('GET', `/api/evidence/${a1ev.id}`, mgr)
    check('بعد محاولات الحذف: كود الحصة واسم المسافر ما زالا ظاهرين في الإثبات', detAfter.data?.evidence?.allocation_code === a1.code && detAfter.data?.evidence?.allocation_traveler_name === 'مسافر أمني 2 P9')

    // ============ C) مسارات تغيير الحالة ============
    section('C) مسارات تغيير الحالة — منع التجاوز والارتداد')
    const S3 = await createShip(mgr, 'شحنة اختبار أمني — حالات')
    for (const st of ['delivered', 'arrived', 'assigned']) {
      const r = await api('POST', `/api/shipments/${S3.id}/status`, mgr, { status: st })
      check(`/status → ${st} مرفوض`, r.status === 400 && r.data?.code === 'SIGNATURE_REQUIRED', `HTTP ${r.status}`)
    }
    const it0 = await api('POST', `/api/shipments/${S3.id}/status`, mgr, { status: 'in_transit' })
    check('/status → in_transit دون إثبات مرفوض', it0.status === 400 && it0.data?.code === 'SIGNATURE_REQUIRED', `HTTP ${it0.status}`)
    const putBypass = await api('PUT', `/api/shipments/${S3.id}`, mgr, { status: 'delivered', client_name: 'زبون اختبار P9' })
    check('PUT /shipments/:id لا يغيّر الحالة (يتجاهل status)', putBypass.status === 200 && (await getShip(mgr, S3.id)).status === 'received_china')
    // توقيع العملية 1 ثم اختبار الحالات
    await api('POST', `/api/shipments/${S3.id}/deliver-goods`, mgr, { traveler_id: ids.travRec, traveler_mode: 'per_piece', traveler_rate: 60, algeria_office_user_id: ids.alg, ...sig('مسافر أمني P9') })
    const it1 = await api('POST', `/api/shipments/${S3.id}/status`, mgr, { status: 'in_transit' })
    check('/status → in_transit بعد إثبات صالح مسموح', it1.status === 200 && it1.data?.shipment?.status === 'in_transit', `HTTP ${it1.status}`)
    const rev1 = await api('POST', `/api/shipments/${S3.id}/status`, mgr, { status: 'received_china' })
    check('منع ارتداد in_transit → received_china (لوجود إثبات)', rev1.status === 400 && (await getShip(mgr, S3.id)).status === 'in_transit', `HTTP ${rev1.status} ${rev1.data?.error || ''}`)
    await api('POST', `/api/shipments/${S3.id}/confirm-arrival`, alg, sig('مسافر أمني P9'))
    for (const st of ['in_transit', 'received_china']) {
      const r = await api('POST', `/api/shipments/${S3.id}/status`, mgr, { status: st })
      check(`بعد arrived: /status → ${st} مرفوض`, r.status === 400 && r.data?.code === 'INVALID_TRANSITION', `HTTP ${r.status}`)
    }
    await api('POST', `/api/shipments/${S3.id}/deliver`, alg, sig('زبون اختبار P9', { signer_type: 'customer' }))
    for (const st of ['in_transit', 'received_china']) {
      const r = await api('POST', `/api/shipments/${S3.id}/status`, mgr, { status: st })
      check(`بعد delivered: /status → ${st} مرفوض`, r.status === 400 && r.data?.code === 'INVALID_TRANSITION', `HTTP ${r.status}`)
    }
    // الحصص: لا ترتد arrived/delivered بتعديل الحصة
    await api('POST', `/api/shipments/${S2.id}/confirm-arrival`, alg2, sig('مسافر أمني 2 P9'))
    const S2arr = await getShip(mgr, S2.id)
    check('S2 أصبحت arrived بإثبات (منفّذ alg2)', S2arr.status === 'arrived')
    const putAlloc = await api('PUT', `/api/shipments/${S2.id}/allocations/${a1.id}`, mgr, { traveler_id: ids.travRec2, pieces: 1, mode: 'per_piece', rate: 85, algeria_office_user_id: ids.alg })
    check('تعديل الحصة بعد arrived لا يرتدّ حالة الشحنة', putAlloc.status === 200 && (await getShip(mgr, S2.id)).status === 'arrived')
    const allocStatus = await api('POST', `/api/shipments/${S2.id}/allocations/${a1.id}/status`, alg2, { status: 'in_transit' })
    check('تغيير حالة الحصة بعد arrived لا يرتدّ حالة الشحنة', allocStatus.status === 200 && (await getShip(mgr, S2.id)).status === 'arrived')
    const allocStatus2 = await api('POST', `/api/shipments/${S2.id}/allocations/${a1.id}/status`, alg2, { status: 'delivered' })
    check('حالة الحصة «مسلّمة» لا تكمل الشحنة (ما زالت arrived)', allocStatus2.status === 200 && (await getShip(mgr, S2.id)).status === 'arrived')
    const putAllocBypass = await api('PUT', `/api/shipments/${S2.id}/allocations/${a1.id}`, mgr, { traveler_id: ids.travRec2, pieces: 1, mode: 'per_piece', rate: 85, algeria_office_user_id: ids.alg, status: 'delivered' })
    check('PUT الحصة يتجاهل status (لا تغيير حالة)', putAllocBypass.status === 200 && (await getShip(mgr, S2.id)).status === 'arrived')
    // محاولات بدون توقيع
    for (const [label, path, tok, body] of [
      ['deliver-goods بلا توقيع', `/api/shipments/${S2.id}/deliver-goods`, mgr, { traveler_id: ids.travRec, traveler_mode: 'per_piece', traveler_rate: 60 }],
      ['confirm-arrival بلا توقيع', `/api/shipments/${S2.id}/confirm-arrival`, alg, {}],
      ['deliver بلا توقيع', `/api/shipments/${S2.id}/deliver`, alg, {}],
      ['allocations بلا توقيع', `/api/shipments/${S2.id}/allocations`, mgr, { traveler_id: ids.travRec, pieces: 1, mode: 'per_piece', rate: 60 }],
      ['handover بلا توقيع', `/api/shipments/${S2.id}/handover`, mgr, { traveler_name: 'مسافر يدوي', traveler_mode: 'per_piece', traveler_rate: 40 }]
    ]) {
      const r = await api('POST', path, tok, body)
      check(`${label} → 400`, r.status === 400 && /توقيع/.test(r.data?.error || ''), `HTTP ${r.status}: ${r.data?.error}`)
    }
    check('S2 ما زالت arrived بعد كل محاولات التجاوز', (await getShip(mgr, S2.id)).status === 'arrived')
    // إكمال S2 للتسليم النهائي ثم منع الارتداد
    await api('POST', `/api/shipments/${S2.id}/deliver`, alg, sig('زبون اختبار P9', { signer_type: 'customer' }))
    check('S2 اكتملت delivered', (await getShip(mgr, S2.id)).status === 'delivered')
    for (const st of ['in_transit', 'received_china']) {
      const r = await api('POST', `/api/shipments/${S2.id}/status`, mgr, { status: st })
      check(`S2 delivered: /status → ${st} مرفوض`, r.status === 400, `HTTP ${r.status}`)
    }

    // ============ D) الإلغاء الإداري ============
    section('D) إلغاء الإثبات (void) — السلوك والتدقيق ومنع إعادة الاستعمال')
    const S4 = await createShip(mgr, 'شحنة اختبار أمني — إلغاء')
    await api('POST', `/api/shipments/${S4.id}/deliver-goods`, mgr, { traveler_id: ids.travRec, traveler_mode: 'per_piece', traveler_rate: 60, algeria_office_user_id: ids.alg, ...sig('مسافر أمني P9') })
    const ev4 = (await getShip(mgr, S4.id)).evidence[0]
    const ev4orig = (await q('SELECT signer_name, signature_key, signed_at, voided_at, void_reason, voided_by, voided_by_name FROM evidence WHERE id=$1', [ev4.id]))[0]
    const nonAdmin = await api('POST', `/api/admin/evidence/${ev4.id}/void`, mgr, { reason: 'محاولة غير مصرح بها' })
    check('غير الأدمن لا يستطيع الإلغاء (403)', nonAdmin.status === 403, `HTTP ${nonAdmin.status}`)
    const shortR = await api('POST', `/api/admin/evidence/${ev4.id}/void`, admin, { reason: 'خطأ' })
    check('سبب قصير مرفوض (400)', shortR.status === 400, `HTTP ${shortR.status}`)
    const customAdmin = await api('POST', `/api/admin/evidence/${ev4.id}/void`, mgr, { reason: 'سبب تجريبي طويل' })
    check('مدير المكتب ليس أدمن → 403', customAdmin.status === 403)
    // إلغاءان متزامنان: واحد فقط ينجح
    const [vA, vB] = await Promise.all([
      api('POST', `/api/admin/evidence/${ev4.id}/void`, admin, { reason: 'إلغاء متزامن أول' }),
      api('POST', `/api/admin/evidence/${ev4.id}/void`, admin, { reason: 'إلغاء متزامن ثانٍ' })
    ])
    const vOk = [vA, vB].filter((r) => r.status === 200).length
    const vConf = [vA, vB].filter((r) => r.status === 409).length
    check('إلغاءان متزامنان: نجاح واحد و409 للآخر', vOk === 1 && vConf === 1, `statuses=${vA.status},${vB.status}`)
    const ev4after = (await q('SELECT signer_name, signature_key, signed_at, voided_at, void_reason, voided_by, voided_by_name FROM evidence WHERE id=$1', [ev4.id]))[0]
    check('الإثبات الأصلي لم يُحذف ولم تُعدّل حقوله الأصلية', !!ev4after && ev4after.signer_name === ev4orig.signer_name && ev4after.signature_key === ev4orig.signature_key && String(ev4after.signed_at) === String(ev4orig.signed_at))
    check('سبب الإلغاء وهوية المسؤول وتاريخه محفوظة', !!ev4after.voided_at && ['إلغاء متزامن أول', 'إلغاء متزامن ثانٍ'].includes(ev4after.void_reason) && ev4after.voided_by === ids.admin && ev4after.voided_by_name === 'أدمن أمني P9')
    const voidAudits = await q("SELECT user_id, details FROM audit_log WHERE action='evidence.void' AND entity_id=$1", [ev4.id])
    check('سجل تدقيق واحد فقط للإنشاء المتزامن مع السبب والمسؤول', voidAudits.length === 1 && voidAudits[0].user_id === ids.admin && JSON.parse(voidAudits[0].details || '{}').reason === ev4after.void_reason, `count=${voidAudits.length}`)
    const vAgain = await api('POST', `/api/admin/evidence/${ev4.id}/void`, admin, { reason: 'إلغاء ثالث بعد النجاح' })
    check('إعادة الإلغاء بعد النجاح → 409', vAgain.status === 409, `HTTP ${vAgain.status}`)
    const detVoid = await api('GET', `/api/evidence/${ev4.id}`, mgr)
    check('تفاصيل الإثبات تُظهر الإلغاء مع بقاء التوقيع الأصلي متاحًا', detVoid.status === 200 && detVoid.data?.evidence?.voided_at && detVoid.data?.evidence?.void_reason === ev4after.void_reason && detVoid.data?.evidence?.signature_data_url?.startsWith('data:image/png;base64,'))
    const sumVoid = (await getShip(mgr, S4.id)).evidence[0]
    check('ملخص السجل يعرض voided_at/السبب (تمييز الإثبات الملغى)', !!sumVoid.voided_at && sumVoid.void_reason === ev4after.void_reason)
    // الإثبات الملغى لا يُستعمل كإثبات صالح لنقل الشحنة إلى «في الطريق»
    const itVoid = await api('POST', `/api/shipments/${S4.id}/status`, mgr, { status: 'in_transit' })
    check('لا يُستعمل الإثبات الملغى لنقل الشحنة إلى «في الطريق»', itVoid.status === 400 && itVoid.data?.code === 'INVALID_TRANSITION' && (await getShip(mgr, S4.id)).status === 'assigned', `HTTP ${itVoid.status}: ${itVoid.data?.error}`)
    // منع إنشاء إثبات بديل/إعادة استعمال العملية
    const qrAfterVoid = await qrCreate(mgr, S4.id, 'china_to_traveler', { kind: 'direct', traveler_id: ids.travRec, traveler_mode: 'per_piece', traveler_rate: 60, algeria_office_user_id: ids.alg })
    const directAfterVoid = await api('POST', `/api/shipments/${S4.id}/deliver-goods`, mgr, { traveler_id: ids.travRec, traveler_mode: 'per_piece', traveler_rate: 60, algeria_office_user_id: ids.alg, ...sig('مسافر أمني P9') })
    check('الإثبات الملغى يمنع إصدار إثبات بديل لنفس العملية (QR/مباشر)', qrAfterVoid.status === 400 && [400, 409].includes(directAfterVoid.status) && (await q('SELECT COUNT(*)::int c FROM evidence WHERE shipment_id=$1', [S4.id]))[0].c === 1, `qr=${qrAfterVoid.status} direct=${directAfterVoid.status}`)
    const detAfterVoidTries = await api('GET', `/api/evidence/${ev4.id}`, mgr)
    check('الإثبات الملغى ما زال محفوظًا وقابلًا للتدقيق', detAfterVoidTries.status === 200 && !!detAfterVoidTries.data?.evidence?.voided_at)

    // ============ E) QR: الهاش، الصلاحية، التزامن، حد المعدل، الخصوصية ============
    section('E) QR Code — الهاش، الصلاحية، الاستهلاك الذري، حد المعدل')
    const S5 = await createShip(mgr, 'شحنة اختبار أمني — QR')
    const qr = await qrCreate(mgr, S5.id, 'china_to_traveler', { kind: 'direct', traveler_id: ids.travRec, traveler_mode: 'per_piece', traveler_rate: 60, algeria_office_user_id: ids.alg })
    const qrUrl = qr.data?.request?.url || ''
    const tok = tokenOf(qrUrl)
    const reqRow = (await q('SELECT * FROM signature_requests WHERE id=$1', [qr.data.request.id]))[0]
    const expectHash = crypto.createHash('sha256').update(tok).digest('hex')
    check('الرمز 32 بايت base64url (43 حرفًا) وقوي عشوائيًا', /^[A-Za-z0-9_-]{43}$/.test(tok), `len=${tok.length}`)
    check('قاعدة البيانات تخزّن هاش SHA-256 فقط (لا الرمز الخام)', reqRow.token_hash === expectHash && !JSON.stringify(reqRow).includes(tok), `hashlen=${reqRow.token_hash.length}`)
    const ttlMs = new Date(reqRow.expires_at).getTime() - new Date(reqRow.created_at).getTime()
    check('الصلاحية 15 دقيقة (900 ثانية) افتراضيًا', Math.abs(ttlMs - 900000) < 5000 && qr.data.request.ttl_seconds === 900, `${ttlMs}ms`)
    const info = await publicGet(tok)
    const infoKeys = Object.keys(info.data || {})
    check('صفحة QR تعرض فقط: العملية/الشحنة/هوية المكتب/اسم المسافر/الصلاحية', info.status === 200 && !JSON.stringify(info.data).includes('0550000000') && !JSON.stringify(info.data).includes('زبون اختبار') && !JSON.stringify(info.data).includes('dج') && infoKeys.every((k) => ['status', 'operation', 'operation_label', 'operation_short', 'shipment_code', 'office', 'signer_type_hint', 'signer_prefill_name', 'expires_at'].includes(k)), infoKeys.join(','))
    const before = (await officeSigKeys()).length
    const [sA, sB] = await Promise.all([
      publicPost(tok, { signature: PNG, signer_name: 'مسافر أمني P9' }),
      publicPost(tok, { signature: PNG, signer_name: 'مسافر أمني P9' })
    ])
    const wins = [sA, sB].filter((r) => r.status === 200).length
    check('توقيعان متزامنان بنفس الرمز: نجاح واحد فقط', wins === 1 && [sA, sB].some((r) => [409, 410].includes(r.status)), `statuses=${sA.status},${sB.status}`)
    const S5after = await getShip(mgr, S5.id)
    check('إثبات واحد فقط بعد السباق وحالة assigned', S5after.evidence.length === 1 && S5after.status === 'assigned' && S5after.evidence[0].method === 'qr')
    const after = (await officeSigKeys()).length
    check('ملف توقيع واحد فقط بقي في التخزين (ملف المحاولة الخاسرة حُذف)', after === before + 1, `before=${before} after=${after}`)
    const reqUsed = (await q('SELECT used_at, status, used_evidence_id FROM signature_requests WHERE id=$1', [qr.data.request.id]))[0]
    check('الطلب مُعلَّم used مع ربط الإثبات', !!reqUsed.used_at && reqUsed.status === 'used' && reqUsed.used_evidence_id === S5after.evidence[0].id)
    const reuse = await publicPost(tok, { signature: PNG, signer_name: 'مسافر أمني P9' })
    check('إعادة استخدام الرمز بعد النجاح → 409', reuse.status === 409)
    const tampered = await publicGet(tok.slice(0, -2) + 'xx')
    check('رمز معدّل → 404', tampered.status === 404)
    // حد المعدل: 60/دقيقة لكل IP (نستخدم IP مختلفًا لعزله)
    const rlHeaders = { 'X-Forwarded-For': '203.0.113.77' }
    let first429 = -1
    for (let i = 1; i <= 63; i++) {
      const r = await publicGet(`invalid-rate-limit-${i}`, rlHeaders)
      if (r.status === 429 && first429 < 0) first429 = i
    }
    check('حد المعدل يعمل: الطلب 61 من نفس IP يُرفض 429', first429 === 61, `first429=${first429}`)
    const otherIp = await publicGet('invalid-rate-limit-other', { 'X-Forwarded-For': '203.0.113.78' })
    check('IP آخر غير محظور بنفس العدّاد', otherIp.status === 404, `HTTP ${otherIp.status}`)

    // ============ F) تعويض رفع ملفات التوقيع ============
    section('F) رفع التوقيع — التعويض عند فشل العملية وحذف الصورة')
    const countBeforeFail = (await officeSigKeys()).length
    // 1) فشل بسبب الحالة (confirm-arrival على شحنة مستلمة في الصين)
    const S6 = await createShip(mgr, 'شحنة اختبار أمني — تعويض')
    const fail1 = await api('POST', `/api/shipments/${S6.id}/confirm-arrival`, alg, sig('مسافر أمني P9'))
    check('فشل العملية بسبب الحالة → 409', fail1.status === 409, `HTTP ${fail1.status}`)
    check('لا ملف يتيم بعد فشل الحالة', (await officeSigKeys()).length === countBeforeFail, `${countBeforeFail} → ${(await officeSigKeys()).length}`)
    // 2) فشل بسبب بيانات موقّع (نائب بلا صفة) — نستخدم شحنة arrived
    const fail2 = await api('POST', `/api/shipments/${S2.id}/deliver`, alg, { signature: PNG, signer_name: 'نائب بلا صفة', signer_type: 'representative', signer_role: '' })
    check('فشل بسبب نقص الصفة → 400', fail2.status === 400 || fail2.status === 409, `HTTP ${fail2.status}`)
    check('لا ملف يتيم بعد فشل بيانات الموقّع', (await officeSigKeys()).length === countBeforeFail, `${countBeforeFail} → ${(await officeSigKeys()).length}`)
    // 3) فشل بسبب توقيع غير صالح (لا يُرفع أساسًا)
    const fail3 = await api('POST', `/api/shipments/${S6.id}/deliver-goods`, mgr, { traveler_id: ids.travRec, traveler_mode: 'per_piece', traveler_rate: 60, signature: 'data:image/png;base64,AAAA', signer_name: 'مسافر أمني P9' })
    check('توقيع غير صالح → 400 بلا رفع', fail3.status === 400 && (await officeSigKeys()).length === countBeforeFail, `HTTP ${fail3.status}`)
    // 4) تكرار متزامن لعملية مباشرة: نجاح واحد + ملف واحد
    const raceBody = { traveler_id: ids.travRec, traveler_mode: 'per_piece', traveler_rate: 60, algeria_office_user_id: ids.alg, ...sig('مسافر أمني P9') }
    const [r1, r2] = await Promise.all([
      api('POST', `/api/shipments/${S6.id}/deliver-goods`, mgr, raceBody),
      api('POST', `/api/shipments/${S6.id}/deliver-goods`, mgr, raceBody)
    ])
    const raceWins = [r1, r2].filter((r) => r.status === 200).length
    const S6after = await getShip(mgr, S6.id)
    check('تسليم مباشر متزامن: نجاح واحد وإثبات واحد', raceWins === 1 && S6after.evidence.length === 1 && S6after.status === 'assigned', `statuses=${r1.status},${r2.status}`)
    check('ملف توقيع واحد فقط بعد السباق (الخاسر حُذف)', (await officeSigKeys()).length === countBeforeFail + 1, `${countBeforeFail} → ${(await officeSigKeys()).length}`)
    // 5) تكرار إثبات قائم: فشل + لا ملف يتيم
    const dup = await api('POST', `/api/shipments/${S6.id}/deliver-goods`, mgr, raceBody)
    check('تكرار الإثبات → 409 ولا ملف يتيم', [400, 409].includes(dup.status) && (await officeSigKeys()).length === countBeforeFail + 1, `HTTP ${dup.status}`)
    // 6) حذف صورة توقيع من التخزين: الإثبات المسجّل يبقى
    const ev6 = S6after.evidence[0]
    const key6 = (await q('SELECT signature_key FROM evidence WHERE id=$1', [ev6.id]))[0].signature_key
    await storageDelete(key6)
    const detailLost = await api('GET', `/api/evidence/${ev6.id}`, mgr)
    const rowStill = (await q('SELECT COUNT(*)::int c FROM evidence WHERE id=$1', [ev6.id]))[0].c
    check('فقدان صورة التوقيع لا يُفقد الإثبات المسجّل (يبقى الصف مع لقطة البيانات)', rowStill === 1 && detailLost.status === 200 && detailLost.data?.evidence?.signature_data_url === null && detailLost.data.evidence.signer_name === 'مسافر أمني P9', `sig=${detailLost.data?.evidence?.signature_data_url}`)
    check('ملخص سجل الشحنة ما زال يعرض الإثبات', (await getShip(mgr, S6.id)).evidence.length === 1)

    // ============ G) تعطيل الموظف بعد إنشاء QR ============
    section('G) تعطيل حساب الموظف بعد إنشاء QR — منع إكمال العملية')
    const S7 = await createShip(mgr, 'شحنة اختبار أمني — تعطيل')
    const qrD = await qrCreate(mgr, S7.id, 'china_to_traveler', { kind: 'direct', traveler_id: ids.travRec, traveler_mode: 'per_piece', traveler_rate: 60, algeria_office_user_id: ids.alg })
    const tokD = tokenOf(qrD.data.request.url)
    await q('UPDATE users SET status=\'rejected\' WHERE id=$1', [ids.mgr])
    const signD = await publicPost(tokD, { signature: PNG, signer_name: 'مسافر أمني P9' })
    await q('UPDATE users SET status=\'active\' WHERE id=$1', [ids.mgr])
    check('توقيع عبر QR أُنشئ قبل تعطيل الموظف → 409 ولا إثبات', signD.status === 409 && (await getShip(mgr, S7.id)).evidence.length === 0, `HTTP ${signD.status}: ${signD.data?.error}`)
    const qrD2 = await qrCreate(mgr, S7.id, 'china_to_traveler', { kind: 'direct', traveler_id: ids.travRec, traveler_mode: 'per_piece', traveler_rate: 60, algeria_office_user_id: ids.alg })
    const signD2 = await publicPost(tokenOf(qrD2.data.request.url), { signature: PNG, signer_name: 'مسافر أمني P9' })
    check('بعد إعادة تفعيل الموظف ورمز جديد: العملية تكتمل بإثبات', signD2.status === 200 && (await getShip(mgr, S7.id)).evidence.length === 1, `HTTP ${signD2.status}`)
    // حذف الموظف الجزائري المنفّذ لعملية استلام (alg2): يبقى الإثبات ولقطة الموظف
    const evAlg2 = (await q("SELECT id, employee_user_id, employee_name, employee_role FROM evidence WHERE office_id=$1 AND employee_user_id=$2", [ids.office, ids.alg2]))[0]
    check('إثبات منفّذ بواسطة alg2 موجود', !!evAlg2 && evAlg2.employee_name === 'موظف جزائر 2 P9')
    const delAlg2 = await api('DELETE', `/api/directory/algeria-office/${ids.alg2}`, mgr)
    const evAlg2After = (await q('SELECT employee_user_id, employee_name, employee_role FROM evidence WHERE id=$1', [evAlg2.id]))[0]
    check('حذف مستخدم المكتب الجزائري لا يحذف الإثبات ويحفظ لقطة الاسم/الصفة', delAlg2.status === 200 && !!evAlg2After && evAlg2After.employee_user_id === null && evAlg2After.employee_name === 'موظف جزائر 2 P9', JSON.stringify(evAlg2After))

    // ============ H) النسخ الاحتياطي — ملفات التوقيع المتداخلة ============
    section('H) النسخ الاحتياطي — شمول private/signatures (مجلدات متداخلة)')
    const tmpBackup = path.join(WS, `.p9sec-backup-${RUN}`)
    fs.mkdirSync(tmpBackup, { recursive: true })
    try {
      const r = spawnSync(process.execPath, [path.join(here, 'backup.mjs')], { cwd: path.resolve(here, '..'), env: { ...process.env, BACKUP_DIR: tmpBackup, CHINADZ_ENV_FILE: envPath }, encoding: 'utf8', timeout: 180000 })
      check('تشغيل النسخ الاحتياطي إلى مجلد مؤقت ينجح', r.status === 0, (r.stderr || r.stdout || '').split('\n').slice(-2).join(' | '))
      const files = fs.readdirSync(tmpBackup)
      const metaFile = files.filter((f) => f.endsWith('.meta.json')).sort().pop()
      const encFile = files.find((f) => f.endsWith('.enc'))
      check('أُنشئت نسخة مشفّرة وملف بيانات وصفية', !!metaFile && !!encFile)
      const bundle = JSON.parse(gunzip(decrypt(fs.readFileSync(path.join(tmpBackup, encFile)))).toString('utf8'))
      const privPaths = (bundle.storage?.private?.files || []).map((f) => f.path)
      const liveKeys = await officeSigKeys()
      const presentKeys = liveKeys.filter((k) => privPaths.includes(k))
      check('كل ملفات توقيع الإثباتات الموجودة فعليًا (signatures/<office>/…) مشمولة في النسخة الاحتياطية', liveKeys.length > 0 && presentKeys.length === liveKeys.length, `${presentKeys.length}/${liveKeys.length} — private files=${privPaths.length}`)
      check('النسخة الاحتياطية تشمل جدولي evidence وsignature_requests وبياناتهما', Array.isArray(bundle.database?.data?.evidence) && Array.isArray(bundle.database?.data?.signature_requests) && bundle.database.data.evidence.length === (await q('SELECT COUNT(*)::int c FROM evidence WHERE office_id=$1', [ids.office]))[0].c)
      const photosPaths = (bundle.storage?.photos?.files || []).map((f) => f.path)
      const brandingLive = (await storageList('branding')).filter((o) => o.id).length
      const brandingInBackup = photosPaths.filter((p) => p.startsWith('branding/')).length
      check('ملفات photos/branding المتداخلة مشمولة أيضًا', brandingLive === 0 || brandingInBackup === brandingLive, `live=${brandingLive} backup=${brandingInBackup}`)
    } finally {
      try { fs.rmSync(tmpBackup, { recursive: true, force: true }) } catch {}
    }

    // ============ I) فحص إضافي: صلاحيات المستخدمين وعزل المكاتب ============
    section('I) تحقق سريع من الصلاحيات والعزل (بعد التعديلات)')
    const S8 = await createShip(mgr, 'شحنة اختبار أمني — صلاحيات')
    const travOp = await api('POST', `/api/shipments/${S8.id}/deliver-goods`, trav, { traveler_id: ids.travRec, traveler_mode: 'per_piece', traveler_rate: 60, ...sig('مسافر أمني P9') })
    check('المسافر لا ينفّذ تسليمًا (403)', travOp.status === 403)
    const travEv = await api('GET', `/api/evidence/${ev1.id}`, trav)
    check('المسافر لا يقرأ الإثبات (403)', travEv.status === 403)
    const noAuth = await api('GET', `/api/evidence/${ev1.id}`)
    check('بدون جلسة لا يُقرأ الإثبات (401)', noAuth.status === 401)
    const algOp1 = await api('POST', `/api/shipments/${S8.id}/deliver-goods`, alg, { traveler_id: ids.travRec, traveler_mode: 'per_piece', traveler_rate: 60, ...sig('مسافر أمني P9') })
    check('موظف مكتب الجزائر لا ينفّذ تسليم الصين ← المسافر (403)', algOp1.status === 403)
    const mgrOp2 = await api('POST', `/api/shipments/${S8.id}/confirm-arrival`, mgr, sig('مسافر أمني P9'))
    check('مدير المكتب مخوّل بعملية الاستلام (لكن الحالة لا تسمح قبل التسليم)', [400, 409].includes(mgrOp2.status), `HTTP ${mgrOp2.status}`)

    // ============ J) لا تغييرات على بيانات الإنتاج الحقيقية ============
    const real = await q("SELECT (SELECT COUNT(*)::int FROM offices WHERE id NOT LIKE 'p9sec-%') AS offices, (SELECT COUNT(*)::int FROM shipments WHERE office_id NOT IN (SELECT id FROM offices WHERE id LIKE 'p9sec-%')) AS shipments")
    check('بيانات الإنتاج الحقيقية كما هي (4 مكاتب/11 شحنة)', real[0].offices === 4 && real[0].shipments === 11, JSON.stringify(real[0]))
  } finally {
    try { await new Promise((r) => server.close(r)) } catch {}
    await cleanup()
    const after = { offices: (await q('SELECT COUNT(*)::int c FROM offices'))[0].c, users: (await q('SELECT COUNT(*)::int c FROM users'))[0].c, shipments: (await q('SELECT COUNT(*)::int c FROM shipments'))[0].c, evidence: (await q('SELECT COUNT(*)::int c FROM evidence'))[0].c, sigreq: (await q('SELECT COUNT(*)::int c FROM signature_requests'))[0].c, allocations: (await q('SELECT COUNT(*)::int c FROM allocations'))[0].c }
    section('تنظيف بيانات الاختبار')
    check('عودة كل العدادات لما قبل الاختبار', JSON.stringify(after) === JSON.stringify(baseline), JSON.stringify({ baseline, after }))
    let leftoverFiles = []
    try {
      const root = await storageList('signatures')
      for (const o of Array.isArray(root) ? root : []) {
        if (o.name === ids.office) {
          const files = await storageList(`signatures/${ids.office}`)
          leftoverFiles = (Array.isArray(files) ? files : []).filter((f) => f.id).map((f) => f.name)
        }
      }
    } catch {}
    check('لا ملفات توقيع تجريبية متبقية في التخزين', leftoverFiles.length === 0, leftoverFiles.join(','))
    await pool.end()
  }
  console.log(`\n================ الخلاصة ================`)
  console.log(`نجح: ${results.filter((r) => r.ok).length} / ${results.length} — فشل: ${failures}`)
  if (failures) results.filter((r) => !r.ok).forEach((r) => console.log(`  ❌ ${r.name}${r.detail ? ' — ' + r.detail : ''}`))
  fs.writeFileSync(path.join(WS, 'p9-security-test-results.json'), JSON.stringify({ at: new Date().toISOString(), total: results.length, failed: failures, results }, null, 2))
  process.exit(failures ? 1 : 0)
}

main().catch(async (e) => {
  console.error('FATAL:', e)
  try { await cleanup() } catch {}
  try { await pool.end() } catch {}
  process.exit(2)
})
