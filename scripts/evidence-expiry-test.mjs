// اختبار انتهاء صلاحية QR فعليًا (صلاحية 2 ثانية) — ChinaDz
// تشغيل: node scripts/evidence-expiry-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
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
process.env.APP_URL = 'http://127.0.0.1:4192'
process.env.SIGN_TTL_SECONDS = '2'
const TTL = 2

const { default: app } = await import('../server/app.js')
const { initDb, db } = await import('../server/db.js')
const { signToken } = await import('../server/auth.js')

const PORT = 4192
const BASE = `http://127.0.0.1:${PORT}`
const RUN = Date.now().toString(36) + crypto.randomBytes(2).toString('hex')
const id = (p) => `p9x-${p}-${RUN}-${crypto.randomBytes(3).toString('hex')}`
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const results = []
let failures = 0
const check = (name, cond, detail = '') => { const ok = !!cond; if (!ok) failures++; results.push({ name, ok, detail }); console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`) }
const ids = { office: id('off'), mgr: id('mgr'), staff: id('staff'), alg: id('alg') }
const users = {}
let server

async function cleanup() {
  try {
    const evs = await db.prepare('SELECT signature_key FROM evidence WHERE office_id=?').all(ids.office)
    for (const e of evs) { try { await fetch(`${process.env.SUPABASE_URL}/storage/v1/object/private/${e.signature_key}`, { method: 'DELETE', headers: { Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}` } }) } catch {} }
    await db.prepare('DELETE FROM evidence WHERE office_id=?').run(ids.office)
    await db.prepare('DELETE FROM signature_requests WHERE office_id=?').run(ids.office)
    await db.prepare('DELETE FROM tracking_stages WHERE shipment_id IN (SELECT id FROM shipments WHERE office_id=?)').run(ids.office)
    await db.prepare('DELETE FROM shipments WHERE office_id=?').run(ids.office)
    await db.prepare('DELETE FROM travelers WHERE office_id=?').run(ids.office)
    await db.prepare('DELETE FROM subscriptions WHERE office_id=?').run(ids.office)
    const uids = Object.keys(users)
    await db.prepare('DELETE FROM audit_log WHERE office_id=? OR user_id = ANY(?)').run(ids.office, uids)
    await db.prepare('DELETE FROM users WHERE id = ANY(?)').run(uids)
    await db.prepare('DELETE FROM offices WHERE id=?').run(ids.office)
  } catch (e) { console.error('cleanup:', e.message) }
}

async function main() {
  await initDb()
  await db.prepare('INSERT INTO offices (id, name, status) VALUES (?,?,?)').run(ids.office, `مكتب اختبار انتهاء QR ${RUN}`, 'active')
  const now = new Date()
  await db.prepare('INSERT INTO subscriptions (id, office_id, plan_months, plan_label, start_date, end_date, status) VALUES (?,?,?,?,?,?,?)').run(id('sub'), ids.office, 1, 'اختبار', now.toISOString(), new Date(now.getTime() + 30 * 86400000).toISOString(), 'active')
  for (const [key, uid, role, branch, name] of [['mgr', ids.mgr, 'manager', 'all', 'مدير انتهاء QR'], ['staff', ids.staff, 'staff', 'china', 'موظف صين'], ['alg', ids.alg, 'staff', 'algeria', 'موظف جزائر']]) {
    await db.prepare('INSERT INTO users (id, role, office_id, branch, name, phone, password_hash, status) VALUES (?,?,?,?,?,?,?,?)').run(uid, role, ids.office, branch, name, `0558${Math.floor(Math.random() * 900000 + 100000)}`, 'x', 'active')
    users[uid] = await db.prepare('SELECT * FROM users WHERE id=?').get(uid)
  }
  const travId = id('trav')
  await db.prepare('INSERT INTO travelers (id, office_id, name) VALUES (?,?,?)').run(travId, ids.office, 'مسافر انتهاء QR')
  const mgr = signToken(users[ids.mgr])
  const alg = signToken(users[ids.alg])
  server = app.listen(PORT)
  await new Promise((r) => server.once('listening', r))
  const call = async (method, p, { token, body } = {}) => { const r = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined }); let data = null; try { data = await r.json() } catch {}; return { status: r.status, data } }
  try {
    check('صلاحية QR المضبوطة للاختبار = ثانيتان', TTL === 2)
    const cs = await call('POST', '/api/shipments', { token: mgr, body: { client_name: 'زبون انتهاء QR', client_phone: '0552222222', description: 'اختبار انتهاء الصلاحية', pieces: 1, weight_per_piece: 3, client_mode: 'per_piece', client_rate: 100 } })
    const S = cs.data.shipment
    check('إنشاء شحنة الاختبار', cs.status === 200 && S.status === 'received_china')
    const qr = await call('POST', '/api/evidence/requests', { token: mgr, body: { shipment_id: S.id, operation: 'china_to_traveler', payload: { kind: 'direct', traveler_id: travId, traveler_mode: 'per_piece', traveler_rate: 50 } } })
    check('إنشاء QR بصلاحية قصيرة (ttl_seconds=2)', qr.status === 200 && qr.data?.request?.ttl_seconds === 2, `HTTP ${qr.status} ${qr.data?.error || ''}`)
    const tok = String(qr.data.request.url).split('/sign/')[1]
    const before = await call('GET', `/api/sign/${tok}`)
    check('قبل انتهاء الصلاحية الرابط يعمل', before.status === 200 && before.data?.status === 'pending')
    const waitMs = Math.max(0, new Date(qr.data.request.expires_at).getTime() - Date.now()) + 900
    console.log(`⏳ انتظار انتهاء الصلاحية (${Math.round(waitMs)}ms)…`)
    await new Promise((r) => setTimeout(r, waitMs))
    const afterGet = await call('GET', `/api/sign/${tok}`)
    check('بعد انتهاء الصلاحية: GET يرفض الرابط (410 expired)', afterGet.status === 410 && afterGet.data?.code === 'expired', `HTTP ${afterGet.status}: ${afterGet.data?.error}`)
    const afterPost = await call('POST', `/api/sign/${tok}`, { body: { signature: PNG, signer_name: 'مسافر انتهاء QR' } })
    check('بعد انتهاء الصلاحية: POST يرفض التوقيع (410)', afterPost.status === 410, `HTTP ${afterPost.status}: ${afterPost.data?.error}`)
    const st = await db.prepare('SELECT * FROM signature_requests WHERE id=?').get(qr.data.request.id)
    check('الطلب مُعلَّم expired (إلغاء فعلي للرمز)', st.status === 'expired' && !st.used_at)
    const s1 = (await call('GET', `/api/shipments/${S.id}`, { token: mgr })).data.shipment
    check('لم يُنشأ إثبات ولم تتغير الشحنة بعد انتهاء الصلاحية', s1.status === 'received_china' && s1.evidence.length === 0)
    const evCount = (await db.prepare('SELECT COUNT(*)::int c FROM evidence WHERE shipment_id=?').get(S.id)).c
    check('لا إثبات في قاعدة البيانات (count=0)', evCount === 0)
    // رمز جديد بعد انتهاء القديم يعمل (استلام المكتب عبر QR)
    const qr2 = await call('POST', '/api/evidence/requests', { token: mgr, body: { shipment_id: S.id, operation: 'china_to_traveler', payload: { kind: 'direct', traveler_id: travId, traveler_mode: 'per_piece', traveler_rate: 50 } } })
    check('إنشاء رمز جديد بعد انتهاء القديم ينجح', qr2.status === 200, `HTTP ${qr2.status}`)
    const tok2 = String(qr2.data.request.url).split('/sign/')[1]
    const okPost = await call('POST', `/api/sign/${tok2}`, { body: { signature: PNG, signer_name: 'مسافر انتهاء QR' } })
    check('الرمز الجديد (قبل انتهائه) يكمل العملية', okPost.status === 200, `HTTP ${okPost.status} ${okPost.data?.error || ''}`)
    const s2 = (await call('GET', `/api/shipments/${S.id}`, { token: mgr })).data.shipment
    check('العملية اكتملت بالتوقيع الجديد مع إثبات واحد', s2.status === 'assigned' && s2.evidence.length === 1 && s2.evidence[0].method === 'qr')
  } finally {
    await new Promise((r) => server.close(r))
    await cleanup()
    const cnt = {
      offices: (await db.prepare('SELECT COUNT(*)::int c FROM offices').get()).c,
      evidence: (await db.prepare('SELECT COUNT(*)::int c FROM evidence').get()).c,
      sigreq: (await db.prepare('SELECT COUNT(*)::int c FROM signature_requests').get()).c
    }
    check('تنظيف كامل (لا بقايا)', cnt.evidence === 0 && cnt.sigreq === 0, JSON.stringify(cnt))
  }
  console.log(`\nالخلاصة: ${results.filter((r) => r.ok).length}/${results.length} — فشل: ${failures}`)
  fs.writeFileSync(path.resolve(here, '..', '..', 'p9-expiry-test-results.json'), JSON.stringify({ at: new Date().toISOString(), total: results.length, failed: failures, results }, null, 2))
  process.exit(failures ? 1 : 0)
}
main().catch(async (e) => { console.error('FATAL:', e); try { await cleanup() } catch {} process.exit(2) })
