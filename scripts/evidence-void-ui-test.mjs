// اختبار واجهة الإثبات الملغى (void) — لقطة سجل الإثباتات وورقة PDF مع شارة الإلغاء
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import bcrypt from 'bcryptjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const WS = path.resolve(here, '..', '..')
const envPath = path.join(WS, '.chinadz-secrets', 'backup.env')
for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/)
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
}
process.env.JWT_SECRET = process.env.JWT_SECRET || 'p9-void-secret-abcdef0123456789abcdef0123456789'
process.env.APP_URL = 'http://127.0.0.1:4198'
process.env.SIGN_TTL_SECONDS = '900'
const PORT = 4198, BASE = `http://127.0.0.1:${PORT}`, CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', CDP_PORT = 9337
const SHOTS = path.join(WS, 'ChinaDz_Phase9_screenshots')
const RUN = Date.now().toString(36) + crypto.randomBytes(2).toString('hex')
const id = (p) => `p9void-${p}-${RUN}-${crypto.randomBytes(3).toString('hex')}`
const results = []
let failures = 0
const check = (name, cond, detail = '') => { const ok = !!cond; if (!ok) failures++; results.push({ name, ok, detail }); console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const { default: app } = await import('../server/app.js')
const { initDb, db } = await import('../server/db.js')
const { signToken } = await import('../server/auth.js')
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 1 })
const q = async (sql, params = []) => (await pool.query(sql, params)).rows
const ids = { office: id('off'), mgr: id('mgr'), alg: id('alg'), trav: id('travU'), admin: id('admin'), travRec: id('tRec') }
const users = {}
let server, chrome

async function api(method, p, token, body) {
  const r = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined })
  let d = null; try { d = await r.json() } catch {}
  return { status: r.status, data: d }
}
class Cdp {
  constructor(wsUrl) { this.wsUrl = wsUrl; this.n = 1; this.pend = new Map(); this.loadSeq = 0 }
  async connect() {
    this.ws = new WebSocket(this.wsUrl)
    await new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = (e) => rej(new Error('WS ' + e?.message)) })
    this.ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && this.pend.has(m.id)) { const p = this.pend.get(m.id); this.pend.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result) } else if (m.method === 'Page.loadEventFired') this.loadSeq++ }
    await this.send('Page.enable'); await this.send('Runtime.enable')
  }
  send(method, params = {}, timeout = 30000) { return new Promise((res, rej) => { const i = this.n++; this.pend.set(i, { res, rej }); this.ws.send(JSON.stringify({ id: i, method, params })); setTimeout(() => { if (this.pend.has(i)) { this.pend.delete(i); rej(new Error('CDP timeout ' + method)) } }, timeout) }) }
  async ev(expr) { const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true }); if (r.exceptionDetails) throw new Error('eval: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result?.value }
  async waitFor(expr, timeout = 15000, label = '') { const t0 = Date.now(); while (Date.now() - t0 < timeout) { try { if (await this.ev(expr)) return true } catch {} await sleep(200) } let diag = ''; try { diag = await this.ev(`JSON.stringify({href:location.href,text:(document.body?.innerText||'').slice(0,200)})`) } catch {} throw new Error(`waitFor timeout (${label}) ${diag}`) }
  async goto(url) { const before = this.loadSeq; await this.send('Page.navigate', { url }); const t0 = Date.now(); while (Date.now() - t0 < 20000) { if (this.loadSeq > before) break; await sleep(100) }; await this.waitFor(`document.readyState === 'complete'`, 15000, 'load'); await sleep(700) }
  async shot(name) { await this.send('Page.bringToFront', {}, 5000).catch(() => {}); const r = await this.send('Page.captureScreenshot', { format: 'png' }, 45000); fs.writeFileSync(path.join(SHOTS, name), Buffer.from(r.data, 'base64')); return name }
}
function killChrome() { try { if (chrome?.pid) spawnSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }) } catch {} }

async function cleanup() {
  try {
    const files = await (await fetch(`${process.env.SUPABASE_URL}/storage/v1/object/list/private`, { method: 'POST', headers: { Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefix: `signatures/${ids.office}`, limit: 1000, offset: 0 }) })).json()
    for (const f of Array.isArray(files) ? files : []) if (f.id) await fetch(`${process.env.SUPABASE_URL}/storage/v1/object/private/signatures/${ids.office}/${f.name}`, { method: 'DELETE', headers: { Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}` } }).catch(() => {})
    const offs = [ids.office]
    await pool.query('DELETE FROM evidence WHERE office_id = ANY($1)', [offs])
    await pool.query('DELETE FROM signature_requests WHERE office_id = ANY($1)', [offs])
    await pool.query('DELETE FROM allocation_stages WHERE allocation_id IN (SELECT id FROM allocations WHERE office_id = ANY($1))', [offs])
    await pool.query('DELETE FROM allocations WHERE office_id = ANY($1)', [offs])
    await pool.query('DELETE FROM tracking_stages WHERE shipment_id IN (SELECT id FROM shipments WHERE office_id = ANY($1))', [offs])
    await pool.query('DELETE FROM notifications WHERE office_id = ANY($1)', [offs])
    await pool.query('DELETE FROM payments WHERE office_id = ANY($1)', [offs])
    await pool.query('DELETE FROM shipments WHERE office_id = ANY($1)', [offs])
    await pool.query('DELETE FROM travelers WHERE office_id = ANY($1)', [offs])
    await pool.query('DELETE FROM subscriptions WHERE office_id = ANY($1)', [offs])
    const uids = Object.keys(users)
    await pool.query('DELETE FROM audit_log WHERE office_id = ANY($1) OR user_id = ANY($2)', [offs, uids])
    await pool.query('DELETE FROM users WHERE id = ANY($1)', [uids])
    await pool.query('DELETE FROM offices WHERE id = ANY($1)', [offs])
  } catch (e) { console.error('cleanup:', e.message) }
}

async function main() {
  await initDb()
  const sig = 'data:image/png;base64,' + fs.readFileSync(path.join(WS, 'p9-sec-sig.png')).toString('base64')
  const realBrand = (await q("SELECT logo, brand_primary, brand_secondary, phone, brand_address FROM offices WHERE name='مكتب ordiz' LIMIT 1"))[0] || {}
  await q('INSERT INTO offices (id, name, status, logo, brand_primary, brand_secondary, phone, brand_address, brand_show_contact) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [ids.office, 'مكتب اختبار P9', 'active', realBrand.logo || null, realBrand.brand_primary || '#003187', realBrand.brand_secondary || '#62e23a', realBrand.phone || null, realBrand.brand_address || null, true])
  await q('INSERT INTO subscriptions (id, office_id, plan_months, plan_label, start_date, end_date, status) VALUES ($1,$2,$3,$4,$5,$6,$7)', [id('sub'), ids.office, 1, 'اختبار', new Date().toISOString(), new Date(Date.now() + 30 * 86400000).toISOString(), 'active'])
  for (const [uid, role, branch, name, phone] of [[ids.mgr, 'manager', 'all', 'مدير اختبار P9', '0559000201'], [ids.alg, 'staff', 'algeria', 'موظف الجزائر P9', '0559000202'], [ids.trav, 'traveler', 'traveler', 'مسافر اختبار P9', '0559000203'], [ids.admin, 'admin', 'all', 'أدمن اختبار P9', '0559000204']]) {
    await q('INSERT INTO users (id, role, office_id, branch, name, phone, password_hash, status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [uid, role, uid === ids.admin ? null : ids.office, branch, name, phone, 'x', 'active'])
    users[uid] = (await q('SELECT * FROM users WHERE id=$1', [uid]))[0]
  }
  await q('INSERT INTO travelers (id, office_id, name, phone_algeria, passport) VALUES ($1,$2,$3,$4,$5)', [ids.travRec, ids.office, 'مسافر اختبار P9', '0661111111', 'P9VOID'])
  const mgr = signToken(users[ids.mgr]), alg = signToken(users[ids.alg]), admin = signToken(users[ids.admin])
  server = app.listen(PORT); await new Promise((r) => server.once('listening', r))
  try {
    const cs = await api('POST', '/api/shipments', mgr, { client_name: 'زبون اختبار P9', client_phone: '0550000000', description: 'شحنة اختبار P9 — إلغاء', pieces: 2, weight_per_piece: 5, client_mode: 'per_piece', client_rate: 100, original_rate: 120 })
    const S = cs.data.shipment
    let r = await api('POST', `/api/shipments/${S.id}/deliver-goods`, mgr, { traveler_id: ids.travRec, traveler_mode: 'per_piece', traveler_rate: 60, algeria_office_user_id: ids.alg, signature: sig, signer_name: 'مسافر اختبار P9' })
    check('تسليم المسافر (S1)', r.status === 200)
    r = await api('POST', `/api/shipments/${S.id}/confirm-arrival`, alg, { signature: sig, signer_name: 'مسافر اختبار P9' })
    check('استلام مكتب الجزائر', r.status === 200)
    r = await api('POST', `/api/shipments/${S.id}/deliver`, alg, { signature: sig, signer_name: 'زبون اختبار P9', signer_type: 'customer', signer_phone: '0550000000' })
    check('التسليم النهائي للزبون', r.status === 200)
    const sh = (await api('GET', `/api/shipments/${S.id}`, mgr)).data.shipment
    const ev3 = sh.evidence.find((e) => e.operation === 'algeria_to_customer')
    const v = await api('POST', `/api/admin/evidence/${ev3.id}/void`, admin, { reason: 'إلغاء اختباري — مراجعة أمنية' })
    check('أدمن يلغي إثبات التسليم النهائي', v.status === 200, `HTTP ${v.status} ${v.data?.error || ''}`)

    // المتصفح
    const prof = path.join(WS, '.chrome-p9void'); try { fs.rmSync(prof, { recursive: true, force: true }) } catch {}
    chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${prof}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--window-size=1440,1000', '--force-device-scale-factor=1', 'about:blank'], { stdio: 'ignore' })
    for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`)).ok) break } catch {} await sleep(250) }
    const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json()
    const page = new Cdp(list.find((t) => t.type === 'page').webSocketDebuggerUrl)
    await page.connect()
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
    await page.goto(`${BASE}/china?token=${mgr}`)
    await page.waitFor(`!!document.querySelector('.office-layout')`, 15000, 'china layout')
    await page.ev(`(() => { const b = [...document.querySelectorAll('.sidebar button')].find(x => (x.innerText || '').includes('السلع')); if (b) b.click(); })()`)
    await page.waitFor(`[...document.querySelectorAll('table.ship-table tbody tr')].some(r => (r.innerText || '').includes(${JSON.stringify(S.code)}))`, 15000, 'row')
    await page.ev(`(() => { const row = [...document.querySelectorAll('table.ship-table tbody tr')].find(r => (r.innerText || '').includes(${JSON.stringify(S.code)})); if (row) row.click(); })()`)
    await page.waitFor(`!!document.querySelector('.ev-section')`, 15000, 'details')
    const state = await page.ev(`(() => { const rows = [...document.querySelectorAll('.ev-row')]; return { voidedRows: rows.filter(r => r.classList.contains('voided')).length, doneRows: rows.filter(r => r.classList.contains('done')).length, voidText: rows.find(r => r.classList.contains('voided'))?.innerText || '', badges: rows.map(r => (r.querySelector('.ev-badge')?.innerText || '').trim()) }; })()`)
    check('سجل الإثباتات: صف ملغى/مصحح واحد وصفّان مكتملان فقط', state.voidedRows === 1 && state.doneRows === 2, JSON.stringify({ voided: state.voidedRows, done: state.doneRows, badges: state.badges }))
    check('الصف الملغى يحمل شارة «ملغى/مصحح» وسبب الإلغاء ولا يظهر كمكتمل', state.voidText.includes('ملغى/مصحح') && state.voidText.includes('إلغاء اختباري — مراجعة أمنية') && state.voidText.includes('زبون اختبار P9'), state.voidText.replace(/\s+/g, ' ').slice(0, 160))
    await page.ev(`document.querySelector('.ev-section').scrollIntoView({ block: 'center' })`)
    await sleep(450)
    await page.shot('27_voided_evidence_section.png')
    // فتح الإثبات الملغى
    await page.ev(`(() => { const b = document.querySelector('.ev-row.voided .ev-item button'); if (b) b.click(); })()`)
    await page.waitFor(`!!document.querySelector('.evidence-print-portal .proof-sheet')`, 15000, 'proof')
    await page.waitFor(`(() => { const img = document.querySelector('.proof-sig-img'); return img && img.complete && img.naturalWidth > 100; })()`, 10000, 'sig img')
    const proof = await page.ev(`document.querySelector('.evidence-print-portal .proof-sheet').innerText`)
    check('ورقة الإثبات تُظهر شارة إلغاء واضحة مع السبب والمسؤول', proof.includes('ملغى/مصحح') && proof.includes('إلغاء اختباري — مراجعة أمنية') && proof.includes('أدمن اختبار P9'))
    check('ورقة الإثبات الملغى تحتفظ بالبيانات الأصلية (الموقّع/الشحنة/الوقت)', proof.includes('زبون اختبار P9') && proof.includes(S.code) && proof.includes('التوقيع'))
    await sleep(350)
    await page.shot('28_voided_proof_banner.png')
    await page.ev(`(() => { const b = [...document.querySelectorAll('.evidence-print-portal button')].find(x => (x.innerText || '').includes('إغلاق')); if (b) b.click(); })()`)
    await sleep(400)
  } finally {
    try { await new Promise((r) => server.close(r)) } catch {}
    killChrome()
    await sleep(400)
    await cleanup()
    const after = await q("SELECT (SELECT COUNT(*)::int FROM offices) offices, (SELECT COUNT(*)::int FROM users) users, (SELECT COUNT(*)::int FROM shipments) shipments, (SELECT COUNT(*)::int FROM evidence) evidence")
    check('تنظيف كامل (لا بقايا)', after[0].offices === 4 && after[0].users === 10 && after[0].shipments === 11 && after[0].evidence === 0, JSON.stringify(after[0]))
    await pool.end()
  }
  console.log(`\nالخلاصة: ${results.filter((r) => r.ok).length}/${results.length} — فشل: ${failures}`)
  fs.writeFileSync(path.join(WS, 'p9-void-ui-results.json'), JSON.stringify({ at: new Date().toISOString(), total: results.length, failed: failures, results }, null, 2))
  process.exit(failures ? 1 : 0)
}
main().catch(async (e) => { console.error('FATAL:', e); try { killChrome() } catch {} try { await cleanup() } catch {} try { await pool.end() } catch {} process.exit(2) })
