// اختبار الإنتاج الفعلي (HTTPS) لنظام التوقيع وإثبات الاستلام — ChinaDz
// ينشئ مكتبًا مؤقتًا على الإنتاج (p9prod-*) ثم يحذفه بالكامل مع ملفات توقيعه ويعيد العدادات لما قبل الاختبار.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import bcrypt from 'bcryptjs'
import pg from 'pg'

const here = path.dirname(fileURLToPath(import.meta.url))
const WS = path.resolve(here, '..', '..')
for (const line of fs.readFileSync(path.join(WS, '.chinadz-secrets', 'backup.env'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/)
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
}
const BASE = 'https://www.chinadz.shop'
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const CDP_PORT = 9336
const SHOTS = path.join(WS, 'ChinaDz_Phase9_screenshots')
fs.mkdirSync(SHOTS, { recursive: true })
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 1 })
const q = (sql, params = []) => pool.query(sql, params)
const R = Date.now().toString(36) + crypto.randomBytes(2).toString('hex')
const id = (p) => `p9prod-${p}-${R}-${crypto.randomBytes(3).toString('hex')}`
const PW = 'P9Prod#' + crypto.randomBytes(6).toString('hex')
const results = []
let failures = 0
const check = (name, cond, detail = '') => { const ok = !!cond; if (!ok) failures++; results.push({ name, ok, detail }); console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const ids = { office: id('off'), mgr: id('mgr'), alg: id('alg'), travUser: id('travU'), travRec: id('trav') }
const officeName = `مكتب اختبار P9 الإنتاج ${R.slice(-3)}`
let chrome = null
const browserErrors = []

class Cdp {
  constructor(wsUrl, name) { this.wsUrl = wsUrl; this.name = name; this.n = 1; this.pend = new Map(); this.loadSeq = 0 }
  async connect() {
    this.ws = new WebSocket(this.wsUrl)
    await new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = (e) => rej(new Error('WS ' + e?.message)) })
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data)
      if (m.id && this.pend.has(m.id)) { const p = this.pend.get(m.id); this.pend.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result) }
      else if (m.method === 'Page.loadEventFired') this.loadSeq++
      else if (m.method === 'Runtime.exceptionThrown') browserErrors.push(`[${this.name}] ${m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text}`)
    }
    await this.send('Page.enable'); await this.send('Runtime.enable'); await this.send('Network.enable')
  }
  send(method, params = {}, timeout = 30000) {
    return new Promise((res, rej) => { const i = this.n++; this.pend.set(i, { res, rej }); this.ws.send(JSON.stringify({ id: i, method, params })); setTimeout(() => { if (this.pend.has(i)) { this.pend.delete(i); rej(new Error('CDP timeout ' + method)) } }, timeout) })
  }
  async ev(expr, awaitPromise = false) { const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise, returnByValue: true }); if (r.exceptionDetails) throw new Error('eval: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result?.value }
  async waitFor(expr, timeout = 20000, label = '') { const t0 = Date.now(); while (Date.now() - t0 < timeout) { try { if (await this.ev(expr)) return true } catch {} await sleep(200) } let diag = ''; try { diag = await this.ev(`JSON.stringify({href:location.href,text:(document.body?.innerText||'').slice(0,200)})`) } catch {} throw new Error(`waitFor timeout (${label}) ${diag}`) }
  async goto(url) { const before = this.loadSeq; await this.send('Page.navigate', { url }); const t0 = Date.now(); while (Date.now() - t0 < 30000) { if (this.loadSeq > before) break; await sleep(120) }; await this.waitFor(`document.readyState === 'complete'`, 20000, 'load'); await this.send('Page.bringToFront', {}, 5000).catch(() => {}); await sleep(800) }
  async viewport(width, height, mobile = false, touch = false) { await this.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile }); await this.send('Emulation.setTouchEmulationEnabled', touch ? { enabled: true, maxTouchPoints: 1 } : { enabled: false }); await sleep(300) }
  async shot(name) { await this.send('Page.bringToFront', {}, 5000).catch(() => {}); let r; try { r = await this.send('Page.captureScreenshot', { format: 'png' }, 45000) } catch { await sleep(900); r = await this.send('Page.captureScreenshot', { format: 'png' }, 45000) } fs.writeFileSync(path.join(SHOTS, name), Buffer.from(r.data, 'base64')); return name }
}

function killChrome() { try { if (chrome?.pid) spawnSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }) } catch {} }
async function launchChrome() {
  const prof = path.join(WS, '.chrome-p9prod')
  try { fs.rmSync(prof, { recursive: true, force: true }) } catch {}
  chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${prof}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--window-size=1440,1000', '--force-device-scale-factor=1', 'about:blank'], { stdio: 'ignore' })
  for (let i = 0; i < 80; i++) { try { const r = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`); if (r.ok) return } catch {} await sleep(250) }
  throw new Error('Chrome did not start')
}
async function newTab() { const r = await fetch(`http://127.0.0.1:${CDP_PORT}/json/new?about:blank`, { method: 'PUT' }); const j = await r.json(); return j.webSocketDebuggerUrl }

async function draw(page, { touch }) {
  await page.send('Page.bringToFront', {}, 5000).catch(() => {})
  await sleep(250)
  await page.ev(`(() => { const c = document.querySelector('.sig-canvas'); if (c) c.scrollIntoView({ block: 'center' }); })()`)
  await sleep(350)
  const rect = await page.ev(`(() => { const c = document.querySelector('.sig-canvas'); if (!c) return null; const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`)
  if (!rect) throw new Error('no signature pad')
  const base = rect.y + rect.h * 0.6, left = rect.x + rect.w * 0.16, right = rect.x + rect.w * 0.84
  const strokes = [[], []]
  for (let i = 0; i <= 26; i++) { const t = i / 26; strokes[0].push({ x: left + (right - left) * t, y: base + Math.sin(t * Math.PI * 2.8) * rect.h * 0.15 - (t < 0.22 ? (0.22 - t) * rect.h * 0.42 : 0) }) }
  for (let i = 0; i <= 12; i++) strokes[1].push({ x: left + (right - left) * 0.12 + (right - left) * 0.6 * (i / 12), y: base + rect.h * 0.22 })
  for (const pts of strokes) {
    if (touch) {
      await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pts[0].x, y: pts[0].y, id: 1 }] })
      for (const p of pts.slice(1)) { await page.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p.x, y: p.y, id: 1 }] }); await sleep(12) }
      const lp = pts[pts.length - 1]; await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ x: lp.x, y: lp.y, id: 1 }] })
    } else {
      await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pts[0].x, y: pts[0].y, button: 'left', clickCount: 1 })
      for (const p of pts.slice(1)) { await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y, button: 'left', buttons: 1 }); await sleep(12) }
      await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pts[pts.length - 1].x, y: pts[pts.length - 1].y, button: 'left', clickCount: 1 })
    }
    await sleep(130)
  }
  await sleep(450)
  const ink = await page.ev(`(() => { const c = document.querySelector('.sig-canvas'); if (!c) return -1; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 20) n++; return n; })()`)
  if (!(ink > 40)) throw new Error('signature pad ink=' + ink)
  return ink
}
const click = async (page, text, within = '') => {
  const scope = within ? `([...document.querySelectorAll(${JSON.stringify(within)})].filter(e => e.getClientRects().length).pop())` : 'document'
  const r = await page.ev(`(() => { const s = ${scope}; if (!s) return 'NO_SCOPE'; const b = [...s.querySelectorAll('button, a')].find(e => e.getClientRects().length && !e.disabled && (e.innerText || '').includes(${JSON.stringify(text)})); if (!b) return 'NOT_FOUND'; b.click(); return 'OK'; })()`)
  if (r !== 'OK') throw new Error(`click(${text}) => ${r}`)
  await sleep(300)
}

async function api(method, p, token, body) {
  const r = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined })
  let d = null; try { d = await r.json() } catch {}
  return { status: r.status, data: d }
}
async function waitShipment(shipId, token, pred, label, timeout = 15000) {
  const t0 = Date.now(); let last = null
  while (Date.now() - t0 < timeout) { const r = await api('GET', `/api/shipments/${shipId}`, token); last = r.data?.shipment || null; if (last && pred(last)) return last; await sleep(300) }
  throw new Error(`waitShipment timeout (${label}) status=${last?.status} ev=${last?.evidence?.length}`)
}

let created = false
let officeBaseline = null
let poolClosed = false
async function cleanup() {
  try {
    const offs = (await q("SELECT id FROM offices WHERE id LIKE 'p9prod-%'")).rows.map((o) => o.id)
    if (offs.length) {
      const evs = (await q('SELECT signature_key FROM evidence WHERE office_id = ANY($1)', [offs])).rows
      for (const e of evs) { try { await fetch(`${process.env.SUPABASE_URL}/storage/v1/object/private/${e.signature_key}`, { method: 'DELETE', headers: { Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}` } }) } catch {} }
      await q('DELETE FROM evidence WHERE office_id = ANY($1)', [offs])
      await q('DELETE FROM signature_requests WHERE office_id = ANY($1)', [offs])
      await q('DELETE FROM allocation_stages WHERE allocation_id IN (SELECT id FROM allocations WHERE office_id = ANY($1))', [offs])
      await q('DELETE FROM allocations WHERE office_id = ANY($1)', [offs])
      await q('DELETE FROM tracking_stages WHERE shipment_id IN (SELECT id FROM shipments WHERE office_id = ANY($1))', [offs])
      await q('DELETE FROM notification_reads WHERE user_id IN (SELECT id FROM users WHERE office_id = ANY($1))', [offs])
      await q('DELETE FROM notifications WHERE office_id = ANY($1)', [offs])
      await q('DELETE FROM traveler_ratings WHERE office_id = ANY($1)', [offs])
      await q('DELETE FROM payments WHERE office_id = ANY($1)', [offs])
      await q('DELETE FROM shipments WHERE office_id = ANY($1)', [offs])
      await q('DELETE FROM travelers WHERE office_id = ANY($1)', [offs])
      await q('DELETE FROM clients WHERE office_id = ANY($1)', [offs])
      await q('DELETE FROM subscriptions WHERE office_id = ANY($1)', [offs])
      const uids = (await q('SELECT id FROM users WHERE office_id = ANY($1)', [offs])).rows.map((u) => u.id)
      if (uids.length) await q('DELETE FROM audit_log WHERE user_id = ANY($1)', [uids])
      await q('DELETE FROM audit_log WHERE office_id = ANY($1)', [offs])
      if (uids.length) await q('DELETE FROM users WHERE id = ANY($1)', [uids])
      await q('DELETE FROM offices WHERE id = ANY($1)', [offs])
    }
  } catch (e) { console.error('cleanup error:', e.message) }
}

async function main() {
  try {
  console.log(`\n=== اختبار الإنتاج الفعلي: ${BASE} ===`)
  // 1) الجداول الجديدة بعد النشر + خط الأساس
  const tables = (await q("SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename IN ('evidence','signature_requests')")).rows.map((r) => r.tablename)
  check('جداول الإثباتات وطلبات التوقيع موجودة في قاعدة الإنتاج (ترحيل آمن)', tables.includes('evidence') && tables.includes('signature_requests'), tables.join(','))
  officeBaseline = {
    offices: (await q('SELECT COUNT(*)::int c FROM offices')).rows[0].c,
    users: (await q('SELECT COUNT(*)::int c FROM users')).rows[0].c,
    shipments: (await q('SELECT COUNT(*)::int c FROM shipments')).rows[0].c,
    evidence: (await q('SELECT COUNT(*)::int c FROM evidence')).rows[0].c,
    sigreq: (await q('SELECT COUNT(*)::int c FROM signature_requests')).rows[0].c,
    allocations: (await q('SELECT COUNT(*)::int c FROM allocations')).rows[0].c
  }
  console.log('خط الأساس:', JSON.stringify(officeBaseline))
  const health = await api('GET', '/api/health')
  check('الموقع الإنتاجي يعمل (health)', health.status === 200)
  // فحوص المراجعة الأمنية على الإنتاج (قراءة فقط)
  const sv = (await q('SELECT schema_version FROM app_settings WHERE id=1')).rows[0]?.schema_version
  check('إصدار مخطط الإنتاج = 3 (ترحيل الحماية مطبَّق)', Number(sv) === 3, `schema_version=${sv}`)
  const fk = (await q("SELECT conname, confdeltype FROM pg_constraint WHERE conrelid='evidence'::regclass AND contype='f'")).rows
  const fkm = Object.fromEntries(fk.map((r) => [r.conname, r.confdeltype]))
  check('قيود evidence الحمائية RESTRICT مفعّلة على الإنتاج', fkm.fk_evidence_shipment === 'r' && fkm.fk_evidence_office === 'r' && fkm.fk_evidence_allocation === 'r', JSON.stringify(fkm))
  const pubGrants = (await q("SELECT COUNT(*)::int c FROM information_schema.role_table_grants WHERE table_schema='public' AND table_name IN ('evidence','signature_requests') AND grantee IN ('anon','authenticated','service_role','PUBLIC')")).rows[0].c
  check('لا صلاحيات لـ anon/authenticated/service_role على جدولي الإثباتات في الإنتاج', pubGrants === 0, `grants=${pubGrants}`)
  const rlsP = (await q("SELECT COUNT(*)::int c FROM pg_policies WHERE tablename IN ('evidence','signature_requests')")).rows[0].c
  check('RLS مفعّل بلا سياسات على جدولي الإثباتات في الإنتاج', rlsP === 0)
  const ownersP = (await q("SELECT DISTINCT tableowner FROM pg_tables WHERE schemaname='public'")).rows.map((r) => r.tableowner)
  check('جداول الإنتاج مملوكة لدور التطبيق chinadz_app فقط', ownersP.length === 1 && ownersP[0] === 'chinadz_app', ownersP.join(','))
  const roleP = (await q("SELECT rolsuper, rolcreatedb, rolcreaterole, rolbypassrls FROM pg_roles WHERE rolname='chinadz_app'")).rows[0]
  check('دور التطبيق chinadz_app بلا صلاحيات عليا في الإنتاج', !roleP.rolsuper && !roleP.rolcreatedb && !roleP.rolcreaterole && !roleP.rolbypassrls, JSON.stringify(roleP))
  // 2) إنشاء مكتب مؤقت + مستخدمين
  const realBrand = (await q("SELECT logo, brand_primary, brand_secondary, phone, brand_address FROM offices WHERE name='مكتب ordiz' LIMIT 1")).rows[0] || {}
  await q('INSERT INTO offices (id, name, status, logo, brand_primary, brand_secondary, phone, brand_address, brand_show_contact) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [ids.office, officeName, 'active', realBrand.logo || null, realBrand.brand_primary || '#003187', realBrand.brand_secondary || '#62e23a', realBrand.phone || null, realBrand.brand_address || null, true])
  await q('INSERT INTO subscriptions (id, office_id, plan_months, plan_label, start_date, end_date, status) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [id('sub'), ids.office, 1, 'اختبار', new Date().toISOString(), new Date(Date.now() + 30 * 86400000).toISOString(), 'active'])
  const hash = bcrypt.hashSync(PW, 10)
  const mk = async (uid, role, branch, name, phone) => { await q('INSERT INTO users (id, role, office_id, branch, name, phone, password_hash, status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [uid, role, ids.office, branch, name, phone, hash, 'active']) }
  const p1 = '0559' + String(Math.floor(Math.random() * 900000) + 100000)
  const p2 = '0558' + String(Math.floor(Math.random() * 900000) + 100000)
  const p3 = '0557' + String(Math.floor(Math.random() * 900000) + 100000)
  await mk(ids.mgr, 'manager', 'all', 'مدير اختبار P9', p1)
  await mk(ids.alg, 'staff', 'algeria', 'موظف الجزائر P9', p2)
  await mk(ids.travUser, 'traveler', 'traveler', 'مسافر اختبار P9', p3)
  await q('INSERT INTO travelers (id, office_id, name, phone_china, phone_algeria, passport, traveler_user_id) VALUES ($1,$2,$3,$4,$5,$6,$7)', [ids.travRec, ids.office, 'مسافر اختبار P9', '0561111111', '0661111111', 'P9PROD-PASS', ids.travUser])
  created = true
  const login = async (phone) => { const r = await api('POST', '/api/auth/login', null, { phone, password: PW }); if (r.status !== 200) throw new Error('login failed ' + r.status + ' ' + JSON.stringify(r.data)); return r.data.token }
  const mgr = await login(p1)
  const alg = await login(p2)
  const trav = await login(p3)
  check('تسجيل دخول المستخدمين المؤقتين عبر HTTPS', !!mgr && !!alg && !!trav)

  // 3) شحنة اختبار
  const cs = await api('POST', '/api/shipments', mgr, { client_name: 'زبون اختبار P9', client_phone: '0550000000', description: 'شحنة اختبار P9 — الإنتاج', pieces: 2, weight_per_piece: 5, client_mode: 'per_piece', client_rate: 100, original_rate: 120 })
  check('إنشاء شحنة اختبار على الإنتاج (بدون توقيع)', cs.status === 200 && cs.data?.shipment?.status === 'received_china', `HTTP ${cs.status}`)
  const S1 = cs.data.shipment

  // 4) QR على الإنتاج — تسليم المسافر (جوال)
  await launchChrome()
  const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json()
  const tabS = new Cdp(list.find((t) => t.type === 'page').webSocketDebuggerUrl, 'staff')
  await tabS.connect()
  const tabM = new Cdp(await newTab(), 'mobile')
  await tabM.connect(); await tabM.viewport(390, 844, true, true)
  const qr1 = await api('POST', '/api/evidence/requests', mgr, { shipment_id: S1.id, operation: 'china_to_traveler', payload: { kind: 'direct', traveler_id: ids.travRec, traveler_mode: 'per_piece', traveler_rate: 60, algeria_office_user_id: ids.alg } })
  check('إنشاء طلب QR على الإنتاج', qr1.status === 200 && qr1.data?.request?.url, `HTTP ${qr1.status} ${qr1.data?.error || ''}`)
  const url1 = qr1.data.request.url
  check('رابط QR يستخدم نطاق الإنتاج https://www.chinadz.shop', url1.startsWith('https://www.chinadz.shop/sign/'), url1.replace(/\/sign\/.*/, '/sign/…'))
  const tok1 = url1.split('/sign/')[1]
  const pub1 = await api('GET', `/api/sign/${tok1}`)
  check('واجهة التوقيع العامة تعمل على الإنتاج (HTTPS)', pub1.status === 200 && pub1.data?.operation === 'china_to_traveler', `HTTP ${pub1.status}`)
  check('صفحة QR الإنتاجية لا تكشف بيانات حساسة', !JSON.stringify(pub1.data).includes('0550000000') && !JSON.stringify(pub1.data).includes('زبون اختبار') && !('client_phone' in (pub1.data || {})))
  const pageRes = await fetch(url1)
  const pageHtml = await pageRes.text()
  check('صفحة /sign/<token> تُقدَّم عبر HTTPS على الإنتاج', pageRes.status === 200 && pageHtml.includes('/assets/app.js'))
  await tabM.goto(url1)
  await tabM.waitFor(`!!document.querySelector('.sign-card')`, 20000, 'prod sign page mobile')
  const signText = await tabM.ev('document.body.innerText')
  check('صفحة التوقيع الإنتاجية تعرض هوية المكتب والعملية والشحنة', signText.includes(officeName) && signText.includes('استلام المسافر من مكتب الصين') && signText.includes(S1.code))
  check('صفحة التوقيع الإنتاجية بلا معلومات حساسة', !signText.includes('زبون اختبار P9') && !signText.includes('0550000000') && !signText.includes('دج'))
  await tabM.shot('prod_01_sign_page_mobile_https.png')
  const ink1 = await draw(tabM, { touch: true })
  check('التوقيع بالإصبع على صفحة الإنتاج يعمل', ink1 > 40, `ink=${ink1}`)
  await tabM.shot('prod_02_sign_page_mobile_signed.png')
  await click(tabM, 'إرسال التوقيع', '.sign-card')
  await tabM.waitFor(`!!document.querySelector('.sign-state') && document.body.innerText.includes('تم إرسال توقيعك بنجاح')`, 20000, 'prod sign success')
  await tabM.shot('prod_03_sign_page_success.png')
  const S1a = await waitShipment(S1.id, mgr, (x) => x.status === 'assigned' && x.evidence.length === 1 && x.evidence[0].method === 'qr', 'prod op1 qr')
  check('توقيع QR على الإنتاج أكمل تسليم المسافر', S1a.status === 'assigned' && S1a.evidence[0].operation === 'china_to_traveler' && S1a.evidence[0].method === 'qr')
  const ev1 = (await api('GET', `/api/evidence/${S1a.evidence[0].id}`, mgr)).data.evidence
  const sigBytes = Math.round((ev1.signature_data_url || '').length * 0.75)
  check('صورة التوقيع محفوظة في التخزين الخاص وتُقرأ فقط للمخوّلين', ev1.signature_data_url?.startsWith('data:image/png;base64,') && sigBytes > 800, `~${sigBytes} بايت`)
  const sigKey = (await q('SELECT signature_key FROM evidence WHERE id=$1', [ev1.id])).rows[0].signature_key
  const pubTry = await fetch(`${process.env.SUPABASE_URL}/storage/v1/object/public/photos/${sigKey}`)
  check('التوقيع غير متاح عبر رابط عام على الإنتاج', !pubTry.ok, `HTTP ${pubTry.status}`)
  const noAuth = await api('GET', `/api/evidence/${ev1.id}`)
  check('قراءة الإثبات تتطلب تسجيل الدخول على الإنتاج', noAuth.status === 401, `HTTP ${noAuth.status}`)

  // 5) استلام مكتب الجزائر عبر QR — حاسوب
  const qr2 = await api('POST', '/api/evidence/requests', alg, { shipment_id: S1.id, operation: 'traveler_to_algeria', payload: {} })
  check('إنشاء QR لاستلام مكتب الجزائر (الإنتاج)', qr2.status === 200, `HTTP ${qr2.status} ${qr2.data?.error || ''}`)
  const tabD = new Cdp(await newTab(), 'desktop')
  await tabD.connect(); await tabD.viewport(1366, 900, false, false)
  await tabD.goto(qr2.data.request.url)
  await tabD.waitFor(`!!document.querySelector('.sign-card')`, 20000, 'prod sign page desktop')
  await tabD.shot('prod_04_sign_page_desktop_https.png')
  await draw(tabD, { touch: false })
  await click(tabD, 'إرسال التوقيع', '.sign-card')
  await tabD.waitFor(`!!document.querySelector('.sign-state') && document.body.innerText.includes('تم إرسال توقيعك بنجاح')`, 20000, 'prod sign success desktop')
  const S1b = await waitShipment(S1.id, alg, (x) => x.status === 'arrived' && x.evidence.length === 2 && x.evidence[1].operation === 'traveler_to_algeria' && x.evidence[1].method === 'qr', 'prod op2 qr')
  check('توقيع QR من الحاسوب أكمل استلام مكتب الجزائر على الإنتاج', S1b.status === 'arrived')

  // 6) تسليم الزبون عبر QR (نائب) — جوال
  const qr3 = await api('POST', '/api/evidence/requests', alg, { shipment_id: S1.id, operation: 'algeria_to_customer', payload: {} })
  check('إنشاء QR للتسليم النهائي (الإنتاج)', qr3.status === 200, `HTTP ${qr3.status} ${qr3.data?.error || ''}`)
  await tabM.goto(qr3.data.request.url)
  await tabM.waitFor(`!!document.querySelector('.sign-card')`, 20000, 'prod sign page op3')
  await click(tabM, 'أستلم نيابة عن الزبون', '.sign-card')
  await tabM.ev(`(() => { const c = document.querySelector('.sign-card'); const inputs = [...c.querySelectorAll('input.input')]; const set = (el, v) => { const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; s.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); }; set(inputs[0], 'أحمد بن علي'); set(inputs[1], 'أخ'); set(inputs[2], '0770000000'); })()`)
  await sleep(300)
  const repText = await tabM.ev('document.body.innerText')
  check('صفحة QR الإنتاجية تتيح الاستلام نيابة عن الزبون مع الاسم والصفة', repText.includes('أستلم نيابة عن الزبون') && repText.includes('صفتك'))
  await draw(tabM, { touch: true })
  await tabM.shot('prod_05_sign_page_rep_mobile_https.png')
  await click(tabM, 'إرسال التوقيع', '.sign-card')
  await tabM.waitFor(`!!document.querySelector('.sign-state') && document.body.innerText.includes('تم إرسال توقيعك بنجاح')`, 20000, 'prod sign success op3')
  await tabM.shot('prod_06_sign_success_rep.png')
  const S1c = await waitShipment(S1.id, alg, (x) => x.status === 'delivered' && x.evidence.length === 3 && x.evidence[2].signer_type === 'representative', 'prod op3 rep')
  const ev3 = S1c.evidence[2]
  check('توقيع نائب الزبون عبر QR أكمل التسليم النهائي على الإنتاج', S1c.status === 'delivered' && ev3.signer_name === 'أحمد بن علي' && ev3.signer_role === 'أخ' && ev3.on_behalf_of === 'زبون اختبار P9', JSON.stringify({ n: ev3.signer_name, r: ev3.signer_role, b: ev3.on_behalf_of }))
  check('ثلاثة إثباتات مستقلة للشحنة على الإنتاج', S1c.evidence.length === 3 && new Set(S1c.evidence.map((e) => e.id)).size === 3)
  for (const st of ['in_transit', 'received_china']) {
    const rr = await api('POST', `/api/shipments/${S1.id}/status`, mgr, { status: st })
    check(`الإنتاج: منع ارتداد شحنة مسلّمة إلى ${st}`, rr.status === 400 && rr.data?.code === 'INVALID_TRANSITION', `HTTP ${rr.status}`)
  }

  // 7) التوقيع المباشر (هاتف الموظف) عبر API على الإنتاج + محاولات التجاوز
  const cs2 = await api('POST', '/api/shipments', mgr, { client_name: 'زبون اختبار P9', client_phone: '0550000000', description: 'شحنة اختبار P9 — توقيع مباشر', pieces: 1, weight_per_piece: 5, client_mode: 'per_piece', client_rate: 100, original_rate: 120 })
  const S2 = cs2.data.shipment
  const sig = ev1.signature_data_url
  const noSig = await api('POST', `/api/shipments/${S2.id}/deliver-goods`, mgr, { traveler_id: ids.travRec, traveler_mode: 'per_piece', traveler_rate: 60, algeria_office_user_id: ids.alg })
  check('رفض التسليم بدون توقيع على الإنتاج', noSig.status === 400 && /توقيع/.test(noSig.data?.error || ''), `HTTP ${noSig.status}`)
  const stBypass = await api('POST', `/api/shipments/${S2.id}/status`, mgr, { status: 'delivered' })
  check('رفض تغيير الحالة إلى «تم التسليم» دون توقيع على الإنتاج', stBypass.status === 400 && stBypass.data?.code === 'SIGNATURE_REQUIRED', `HTTP ${stBypass.status}`)
  const travBypass = await api('POST', `/api/shipments/${S2.id}/deliver-goods`, trav, { traveler_id: ids.travRec, traveler_mode: 'per_piece', traveler_rate: 60, signature: sig, signer_name: 'مسافر اختبار P9' })
  check('المسافر لا يستطيع تنفيذ التسليم على الإنتاج', travBypass.status === 403, `HTTP ${travBypass.status}`)
  const d1 = await api('POST', `/api/shipments/${S2.id}/deliver-goods`, mgr, { traveler_id: ids.travRec, traveler_mode: 'per_piece', traveler_rate: 60, algeria_office_user_id: ids.alg, signature: sig, signer_name: 'مسافر اختبار P9' })
  check('التوقيع المباشر (هاتف الموظف) لتسليم المسافر على الإنتاج', d1.status === 200 && d1.data?.shipment?.status === 'assigned' && d1.data.shipment.evidence?.[0]?.method === 'device', `HTTP ${d1.status} ${d1.data?.error || ''}`)
  const d2 = await api('POST', `/api/shipments/${S2.id}/confirm-arrival`, alg, { signature: sig, signer_name: 'مسافر اختبار P9' })
  check('التوقيع المباشر لاستلام مكتب الجزائر على الإنتاج', d2.status === 200 && d2.data?.shipment?.status === 'arrived', `HTTP ${d2.status} ${d2.data?.error || ''}`)
  const d3 = await api('POST', `/api/shipments/${S2.id}/deliver`, alg, { signature: sig, signer_name: 'زبون اختبار P9', signer_type: 'customer' })
  check('التوقيع المباشر للتسليم النهائي للزبون على الإنتاج', d3.status === 200 && d3.data?.shipment?.status === 'delivered', `HTTP ${d3.status} ${d3.data?.error || ''}`)
  const S2done = await waitShipment(S2.id, mgr, (x) => x.status === 'delivered' && x.evidence.length === 3 && x.evidence.every((e) => e.method === 'device'), 'prod direct flow')
  check('ثلاثة إثباتات مباشرة مستقلة على الإنتاج', S2done.evidence.length === 3)

  // 8) الصلاحيات على الإنتاج
  const travEv = await api('GET', `/api/evidence/${ev1.id}`, trav)
  check('المسافر لا يصل إلى الإثبات على الإنتاج', travEv.status === 403, `HTTP ${travEv.status}`)
  const otherAdmin = await api('GET', `/api/evidence/${ev1.id}`)
  check('بدون جلسة لا يُقرأ الإثبات على الإنتاج', otherAdmin.status === 401, `HTTP ${otherAdmin.status}`)
  const algEv = await api('GET', `/api/evidence/${ev1.id}`, alg)
  check('موظف الجزائر (نفس المكتب) يقرأ الإثبات على الإنتاج', algEv.status === 200 && algEv.data?.evidence?.office?.name?.includes('P9'))
  const del = await api('DELETE', `/api/shipments/${S1.id}`, mgr)
  check('رفض حذف شحنة عليها إثباتات على الإنتاج', del.status === 409, `HTTP ${del.status}`)

  // 9) عدم تأثر بيانات الإنتاج الحقيقية
  const realOffices = (await q("SELECT COUNT(*)::int c FROM offices WHERE id NOT LIKE 'p9prod-%'")).rows[0].c
  check('مكاتب الإنتاج الحقيقية لم تتأثر (4 مكاتب)', realOffices === 4, `count=${realOffices}`)
  const realShip = (await q("SELECT COUNT(*)::int c FROM shipments WHERE office_id NOT IN (SELECT id FROM offices WHERE id LIKE 'p9prod-%')")).rows[0].c
  check('شحنات الإنتاج الحقيقية لم تتأثر', realShip === officeBaseline.shipments, `${officeBaseline.shipments} → ${realShip}`)
  check('لا أخطاء JavaScript في صفحات التوقيع الإنتاجية', browserErrors.filter((e) => !/favicon/.test(e)).length === 0, browserErrors.slice(0, 3).join(' | '))
} finally {
  killChrome()
  try { await new Promise((r) => setTimeout(r, 600)) } catch {}
  await cleanup()
  const after = {
    offices: (await q('SELECT COUNT(*)::int c FROM offices')).rows[0].c,
    users: (await q('SELECT COUNT(*)::int c FROM users')).rows[0].c,
    shipments: (await q('SELECT COUNT(*)::int c FROM shipments')).rows[0].c,
    evidence: (await q('SELECT COUNT(*)::int c FROM evidence')).rows[0].c,
    sigreq: (await q('SELECT COUNT(*)::int c FROM signature_requests')).rows[0].c,
    allocations: (await q('SELECT COUNT(*)::int c FROM allocations')).rows[0].c
  }
  console.log('\n=== تنظيف الإنتاج ===')
  check('تنظيف كامل: عودة المكاتب/المستخدمين/الشحنات لما قبل الاختبار', officeBaseline && after.offices === officeBaseline.offices && after.users === officeBaseline.users && after.shipments === officeBaseline.shipments, JSON.stringify({ baseline: officeBaseline, after }))
  check('تنظيف كامل: لا إثباتات/طلبات/حصص متبقية', after.evidence === officeBaseline?.evidence && after.sigreq === officeBaseline?.sigreq && after.allocations === officeBaseline?.allocations, JSON.stringify(after))
  await pool.end()
  poolClosed = true
  }
}
main().catch(async (e) => { console.error('FATAL:', e); try { killChrome() } catch {} if (!poolClosed) { try { await cleanup() } catch {} try { await pool.end() } catch {} } process.exit(2) }).then(() => {
  console.log(`\n================ الخلاصة ================`)
  console.log(`نجح: ${results.filter((r) => r.ok).length} / ${results.length} — فشل: ${failures}`)
  if (failures) results.filter((r) => !r.ok).forEach((r) => console.log(`  ❌ ${r.name}${r.detail ? ' — ' + r.detail : ''}`))
  fs.writeFileSync(path.join(WS, 'p9-prod-test-results.json'), JSON.stringify({ at: new Date().toISOString(), base: BASE, total: results.length, failed: failures, results }, null, 2))
  process.exit(failures ? 1 : 0)
})
