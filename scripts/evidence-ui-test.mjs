// اختبار الواجهة الكامل: متصفح Chrome (سطح المكتب + الجوال)، التوقيع بالرسم، QR، سجل الإثباتات، PDF/الطباعة
// تشغيل: node scripts/evidence-ui-test.mjs
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const WS = path.resolve(here, '..', '..')
const envPath = path.resolve(WS, '.chinadz-secrets', 'backup.env')
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/)
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}
process.env.JWT_SECRET = process.env.JWT_SECRET || 'p9-local-secret-abcdef0123456789abcdef0123456789'
process.env.APP_URL = 'http://127.0.0.1:4193'
process.env.SIGN_TTL_SECONDS = '900'
const PORT = 4193
const BASE = `http://127.0.0.1:${PORT}`
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const CDP_PORT = 9333
const SHOTS = path.join(WS, 'ChinaDz_Phase9_screenshots')
fs.mkdirSync(SHOTS, { recursive: true })

const { default: app } = await import('../server/app.js')
const { initDb, db } = await import('../server/db.js')
const { signToken } = await import('../server/auth.js')

const RUN = Date.now().toString(36) + crypto.randomBytes(2).toString('hex')
const id = (p) => `p9ui-${p}-${RUN}-${crypto.randomBytes(3).toString('hex')}`
const results = []
let failures = 0
function check(name, cond, detail = '') {
  const ok = !!cond
  if (!ok) failures++
  results.push({ name, ok, detail })
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const ids = { office: id('off'), mgr: id('mgr'), alg: id('alg'), traveler: id('travU'), travelerRec: id('travRec') }
const users = {}
let server, chrome
const browserErrors = []
const badResponses = []

// ================= CDP =================
class CdpPage {
  constructor(wsUrl, name) {
    this.wsUrl = wsUrl
    this.name = name
    this.nextId = 1
    this.pending = new Map()
    this.handlers = []
  }
  async connect() {
    this.ws = new WebSocket(this.wsUrl)
    await new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = (e) => rej(new Error('WS error ' + e?.message)) })
    this.ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data)
      if (msg.id && this.pending.has(msg.id)) { const { res, rej } = this.pending.get(msg.id); this.pending.delete(msg.id); if (msg.error) rej(new Error(msg.error.message)); else res(msg.result) }
      else if (msg.method) this.handlers.forEach((h) => h(msg))
    }
    await this.send('Page.enable'); await this.send('Runtime.enable'); await this.send('Log.enable'); await this.send('Network.enable')
    this.loadSeq = 0
    this.handlers.push((msg) => { if (msg.method === 'Page.loadEventFired') this.loadSeq++ })
    this.handlers.push((msg) => {
      if (msg.method === 'Runtime.exceptionThrown') browserErrors.push(`[${this.name}] ${msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text}`)
      if (msg.method === 'Log.entryAdded' && msg.params.entry?.level === 'error') browserErrors.push(`[${this.name}] ${msg.params.entry.text}`)
      if (msg.method === 'Network.responseReceived') { const r = msg.params.response; if (r.status >= 400 && !r.url.includes('favicon')) badResponses.push(`[${this.name}] ${r.status} ${r.url}`) }
    })
  }
  send(method, params = {}, timeout = 30000) {
    return new Promise((res, rej) => {
      const id = this.nextId++
      this.pending.set(id, { res, rej })
      this.ws.send(JSON.stringify({ id, method, params }))
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); rej(new Error('CDP timeout: ' + method)) } }, timeout)
    })
  }
  async evaluate(expression, awaitPromise = false) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true })
    if (r.exceptionDetails) throw new Error('eval error: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text))
    return r.result?.value
  }
  async waitFor(expression, timeout = 15000, label = '') {
    const t0 = Date.now()
    while (Date.now() - t0 < timeout) {
      try { if (await this.evaluate(expression)) return true } catch {}
      await sleep(150)
    }
    let diag = ''
    try {
      diag = await this.evaluate(`JSON.stringify({ href: location.href, title: document.title, text: (document.body?.innerText || '').slice(0, 260) })`)
    } catch {}
    throw new Error(`waitFor timeout (${label || expression.slice(0, 80)}) diag=${diag} errs=${JSON.stringify(browserErrors.slice(-3))} nets=${JSON.stringify(badResponses.slice(-3))}`)
  }
  async goto(url) {
    const before = this.loadSeq
    await this.send('Page.navigate', { url })
    const t0 = Date.now()
    while (Date.now() - t0 < 20000) {
      if (this.loadSeq > before) break
      await sleep(100)
    }
    await this.waitFor(`document.readyState === 'complete'`, 20000, 'load ' + url)
    await sleep(700)
  }
  async viewport(width, height, mobile = false, touch = false) {
    await this.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile })
    await this.send('Emulation.setTouchEmulationEnabled', touch ? { enabled: true, maxTouchPoints: 1 } : { enabled: false })
    await sleep(250)
  }
  async shot(name, { full = false } = {}) {
    const params = { format: 'png' }
    if (full) {
      const m = await this.send('Page.getLayoutMetrics')
      const cs = m.cssContentSize || m.contentSize
      params.captureBeyondViewport = true
      params.clip = { x: 0, y: 0, width: Math.ceil(cs.width), height: Math.ceil(cs.height), scale: 1 }
    }
    let r
    try { await this.send('Page.bringToFront', {}, 5000).catch(() => {}) } catch {}
    try { r = await this.send('Page.captureScreenshot', params, 45000) } catch (e) { await sleep(900); r = await this.send('Page.captureScreenshot', params, 45000) }
    const file = path.join(SHOTS, name)
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'))
    return file
  }
  // لقطة لعنصر محدد (مثل ورقة الإثبات في وضع الطباعة) — تتجنب مشكلة captureBeyondViewport مع RTL
  async shotElement(name, selector) {
    const measure = `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.max(0, b.x + window.scrollX), y: Math.max(0, b.y + window.scrollY), w: Math.round(b.width), h: Math.round(b.height) }; })()`
    await this.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (el) el.scrollIntoView({ block: 'start', inline: 'nearest' }); })()`)
    await sleep(350)
    const box = await this.evaluate(measure)
    if (!box || !box.w || !box.h) throw new Error('shotElement: element not found ' + selector)
    await this.send('Page.bringToFront', {}, 5000).catch(() => {})
    let r
    try { r = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: box.x, y: box.y, width: box.w, height: box.h, scale: 1 } }, 45000) } catch (e) { await sleep(900); r = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: box.x, y: box.y, width: box.w, height: box.h, scale: 1 } }, 45000) }
    const file = path.join(SHOTS, name)
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'))
    return file
  }
  async pdf(name) {
    const r = await this.send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true })
    const file = path.join(SHOTS, name)
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'))
    return file
  }
}

// ================= helpers =================
async function clickIn(page, text, { within = '', exact = false } = {}) {
  const scopeExpr = within === '__top__'
    ? `([...document.querySelectorAll('.overlay')].filter(e => e.getClientRects().length).pop())`
    : within
      ? `([...document.querySelectorAll(${JSON.stringify(within)})].filter(e => e.getClientRects().length).pop())`
      : 'document'
  const res = await page.evaluate(`(() => {
    const scope = ${scopeExpr};
    if (!scope) return 'NO_SCOPE';
    const cands = [...scope.querySelectorAll('button, a, [role=button]')].filter(e => e.getClientRects().length && !e.disabled);
    const el = cands.find(e => ${exact ? `(e.innerText || '').trim() === ${JSON.stringify(text)}` : `(e.innerText || '').trim().includes(${JSON.stringify(text)})`});
    if (!el) return 'NOT_FOUND';
    el.click();
    return 'OK';
  })()`)
  if (res !== 'OK') throw new Error(`clickIn(${text}${within ? ' in ' + within : ''}) => ${res}`)
  await sleep(250)
}
async function rowClick(page, code) {
  const r = await page.evaluate(`(() => { const rows = [...document.querySelectorAll('table.ship-table tbody tr')]; const row = rows.find(r => (r.innerText || '').includes(${JSON.stringify(code)})); if (!row) return 'NOT_FOUND'; row.click(); return 'OK'; })()`)
  if (r !== 'OK') throw new Error(`rowClick(${code}) => ${r}`)
  await sleep(300)
}
async function rowBtn(page, code, label) {
  const r = await page.evaluate(`(() => { const rows = [...document.querySelectorAll('table.ship-table tbody tr')]; const row = rows.find(r => (r.innerText || '').includes(${JSON.stringify(code)})); if (!row) return 'NOT_FOUND'; const b = [...row.querySelectorAll('button')].find(x => (x.innerText || '').includes(${JSON.stringify(label)})); if (!b) return 'NO_BTN'; b.click(); return 'OK'; })()`)
  if (r !== 'OK') {
    let detail = ''
    try { detail = await page.evaluate(`[...document.querySelectorAll('table.ship-table tbody tr')].map(r => (r.innerText || '').replace(/\\s+/g, ' ').slice(0, 160)).join(' || ')`) } catch {}
    throw new Error(`rowBtn(${code}, ${label}) => ${r} rows=${detail}`)
  }
  await sleep(350)
}
async function waitRowText(page, code, text, timeout = 15000) {
  await page.waitFor(`(() => { const rows = [...document.querySelectorAll('table.ship-table tbody tr')]; const row = rows.find(r => (r.innerText || '').includes(${JSON.stringify(code)})); return !!row && (row.innerText || '').includes(${JSON.stringify(text)}); })()`, timeout, `row ${code} text ${text}`)
}
async function waitRow(page, code, timeout = 15000) {
  await page.waitFor(`[...document.querySelectorAll('table.ship-table tbody tr')].some(r => (r.innerText || '').includes(${JSON.stringify(code)}))`, timeout, 'row ' + code)
}
async function waitTopText(page, text, timeout = 15000) {
  await page.waitFor(`(() => { const o = [...document.querySelectorAll('.overlay')].filter(e => e.getClientRects().length).pop(); return !!o && (o.innerText || '').includes(${JSON.stringify(text)}); })()`, timeout, 'modal text ' + text)
}
async function noOverflow(page, label, expectWidth = 0) {
  const r = await page.evaluate(`({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bodySw: document.body.scrollWidth, ow: window.outerWidth })`)
  check(`لا تمرير أفقي زائد — ${label}`, r.sw <= r.iw + 2 && (!expectWidth || r.iw === expectWidth), JSON.stringify(r))
}
const modalExpr = `[...document.querySelectorAll('.overlay')].filter(e => e.getClientRects().length).pop()`

async function drawInPad(page, { touch = false } = {}) {
  await page.evaluate(`(() => { const c = [...document.querySelectorAll('.sig-canvas')].filter(e => e.getClientRects().length).pop(); if (c) c.scrollIntoView({ block: 'center' }); })()`)
  await sleep(300)
  const rect = await page.evaluate(`(() => { const c = [...document.querySelectorAll('.sig-canvas')].filter(e => e.getClientRects().length).pop(); if (!c) return null; const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`)
  if (!rect) throw new Error('لا توجد لوحة توقيع')
  const base = rect.y + rect.h * 0.60
  const left = rect.x + rect.w * 0.16
  const right = rect.x + rect.w * 0.84
  const main = []
  for (let i = 0; i <= 26; i++) {
    const t = i / 26
    main.push({ x: left + (right - left) * t, y: base + Math.sin(t * Math.PI * 2.8) * rect.h * 0.15 - (t < 0.22 ? (0.22 - t) * rect.h * 0.42 : 0) })
  }
  const under = []
  for (let i = 0; i <= 12; i++) { under.push({ x: left + (right - left) * 0.12 + (right - left) * 0.6 * (i / 12), y: base + rect.h * 0.22 }) }
  const strokes = [main, under]
  for (const pts of strokes) {
    if (touch) {
      await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pts[0].x, y: pts[0].y, id: 1 }] })
      for (const p of pts.slice(1)) { await page.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p.x, y: p.y, id: 1 }] }); await sleep(12) }
      const lastP = pts[pts.length - 1]
      await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ x: lastP.x, y: lastP.y, id: 1 }] })
    } else {
      await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pts[0].x, y: pts[0].y, button: 'left', clickCount: 1 })
      for (const p of pts.slice(1)) { await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y, button: 'left', buttons: 1 }); await sleep(12) }
      await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pts[pts.length - 1].x, y: pts[pts.length - 1].y, button: 'left', clickCount: 1 })
    }
    await sleep(120)
  }
  await sleep(350)
  // تحقق من وجود حبر على اللوحة
  const ink = await page.evaluate(`(() => { const c = [...document.querySelectorAll('.sig-canvas')].filter(e => e.getClientRects().length).pop(); if (!c) return -1; try { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 20) n++; return n; } catch { return -2; } })()`)
  if (!(ink > 40)) throw new Error('لم يُرسم التوقيع على اللوحة (ink=' + ink + ')')
  return ink
}

async function api(method, p, token, body) {
  const r = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined })
  let data = null; try { data = await r.json() } catch {}
  return { status: r.status, data }
}
async function waitEvidence(shipId, count, token, timeout = 12000) {
  const t0 = Date.now()
  while (Date.now() - t0 < timeout) {
    const r = await api('GET', `/api/shipments/${shipId}`, token)
    if ((r.data?.shipment?.evidence || []).length >= count) return r.data.shipment
    await sleep(300)
  }
  throw new Error(`انتظار الإثباتات فشل (${count}) للشحنة ${shipId}`)
}
// انتظار تحقق شرط كامل على الشحنة (الحالة + الإثباتات) — لأن استجابة GET قد تتداخل مع عملية كتابة جارية
async function waitShipment(shipId, token, pred, label, timeout = 15000) {
  const t0 = Date.now()
  let last = null
  while (Date.now() - t0 < timeout) {
    const r = await api('GET', `/api/shipments/${shipId}`, token)
    last = r.data?.shipment || null
    if (last && pred(last)) return last
    await sleep(250)
  }
  throw new Error(`waitShipment timeout (${label}) — status=${last?.status} ev=${JSON.stringify((last?.evidence || []).map((e) => ({ o: e.operation, m: e.method, t: e.signer_type })))}`)
}

async function setup() {
  await initDb()
  const now = new Date()
  // هوية مرئية للاختبار (منسوخة من مكتب حقيقي — قراءة فقط)
  const logo = 'https://ouprtiktwwjctpiayevq.supabase.co/storage/v1/object/public/photos/bc5c352a-daf7-4521-b683-8b3d593d39fb.png'
  await db.prepare('INSERT INTO offices (id, name, status, logo, brand_primary, brand_secondary, phone, brand_address, brand_show_contact) VALUES (?,?,?,?,?,?,?,?,?)').run(ids.office, 'مكتب اختبار P9', 'active', logo, '#003187', '#62e23a', '0550000002', 'فندق ليجوند 5131 — سطيف', true)
  await db.prepare('INSERT INTO subscriptions (id, office_id, plan_months, plan_label, start_date, end_date, status) VALUES (?,?,?,?,?,?,?)').run(id('sub'), ids.office, 1, 'اختبار', now.toISOString(), new Date(now.getTime() + 30 * 86400000).toISOString(), 'active')
  for (const [key, uid, role, branch, name, phone] of [
    ['mgr', ids.mgr, 'manager', 'all', 'مدير اختبار P9', '0559111101'],
    ['alg', ids.alg, 'staff', 'algeria', 'موظف الجزائر P9', '0559111102'],
    ['trav', ids.traveler, 'traveler', 'traveler', 'مسافر اختبار P9', '0559111103']
  ]) {
    await db.prepare('INSERT INTO users (id, role, office_id, branch, name, phone, password_hash, status) VALUES (?,?,?,?,?,?,?,?)').run(uid, role, ids.office, branch, name, phone, 'x', 'active')
    users[uid] = await db.prepare('SELECT * FROM users WHERE id=?').get(uid)
  }
  await db.prepare('INSERT INTO travelers (id, office_id, name, phone_china, phone_algeria, passport, traveler_user_id) VALUES (?,?,?,?,?,?,?)').run(ids.travelerRec, ids.office, 'مسافر اختبار P9', '0561111111', '0661111111', 'P9UI-PASS', ids.traveler)
  const tokens = { mgr: signToken(users[ids.mgr]), alg: signToken(users[ids.alg]) }
  return tokens
}

async function cleanup() {
  try {
    const evs = await db.prepare('SELECT signature_key FROM evidence WHERE office_id=?').all(ids.office)
    for (const e of evs) { try { await fetch(`${process.env.SUPABASE_URL}/storage/v1/object/private/${e.signature_key}`, { method: 'DELETE', headers: { Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}` } }) } catch {} }
    await db.prepare('DELETE FROM evidence WHERE office_id=?').run(ids.office)
    await db.prepare('DELETE FROM signature_requests WHERE office_id=?').run(ids.office)
    await db.prepare('DELETE FROM allocation_stages WHERE allocation_id IN (SELECT id FROM allocations WHERE office_id=?)').run(ids.office)
    await db.prepare('DELETE FROM allocations WHERE office_id=?').run(ids.office)
    await db.prepare('DELETE FROM tracking_stages WHERE shipment_id IN (SELECT id FROM shipments WHERE office_id=?)').run(ids.office)
    await db.prepare('DELETE FROM notifications WHERE office_id=?').run(ids.office)
    await db.prepare('DELETE FROM payments WHERE office_id=?').run(ids.office)
    await db.prepare('DELETE FROM shipments WHERE office_id=?').run(ids.office)
    await db.prepare('DELETE FROM travelers WHERE office_id=?').run(ids.office)
    await db.prepare('DELETE FROM subscriptions WHERE office_id=?').run(ids.office)
    const uids = Object.keys(users)
    await db.prepare('DELETE FROM audit_log WHERE office_id=? OR user_id = ANY(?)').run(ids.office, uids)
    await db.prepare('DELETE FROM users WHERE id = ANY(?)').run(uids)
    await db.prepare('DELETE FROM offices WHERE id=?').run(ids.office)
  } catch (e) { console.error('cleanup:', e.message) }
}

function killChrome() {
  try { if (chrome?.pid) spawnSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }) } catch {}
}
async function launchChrome() {
  const profile = path.join(WS, '.chrome-p9')
  try { fs.rmSync(profile, { recursive: true, force: true }) } catch {}
  chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--window-size=1440,1000', '--force-device-scale-factor=1', 'about:blank'], { stdio: 'ignore' })
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`); if (r.ok) return await r.json() } catch {}
    await sleep(250)
  }
  throw new Error('Chrome CDP لم يبدأ')
}
async function newTab() {
  let r = await fetch(`http://127.0.0.1:${CDP_PORT}/json/new?about:blank`, { method: 'PUT' })
  if (!r.ok) r = await fetch(`http://127.0.0.1:${CDP_PORT}/json/new?about:blank`)
  const j = await r.json()
  return j.webSocketDebuggerUrl
}

function pdfInfo(buf) {
  const s = buf.toString('latin1')
  const pages = (s.match(/\/Type\s*\/Page[^s]/g) || []).length
  const mb = s.match(/\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]/)
  const box = mb ? mb.slice(1, 5).map(Number) : null
  const images = (s.match(/\/Subtype\s*\/Image/g) || []).length
  return { pages, box, images, bytes: buf.length }
}

async function main() {
  const tokens = await setup()
  server = app.listen(PORT)
  await new Promise((r) => server.once('listening', r))
  await launchChrome()
  const tabA = new CdpPage((await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json()).find((t) => t.type === 'page').webSocketDebuggerUrl, 'staff')
  await tabA.connect()
  await tabA.viewport(1440, 1000, false, false)

  // شحنات الاختبار عبر API (وضع السلعة نفسه بلا توقيع)
  const mk = async (desc, extra = {}) => (await api('POST', '/api/shipments', tokens.mgr, { client_name: 'زبون اختبار P9', client_phone: '0550000000', description: desc, city_china: 'قوانغتشو', city_algeria: 'سطيف', pieces: 2, weight_per_piece: 5, client_mode: 'per_piece', client_rate: 100, original_rate: 120, ...extra })).data.shipment
  const S1 = await mk('شحنة اختبار P9 — توقيع مباشر')
  const S2 = await mk('شحنة اختبار P9 — QR')
  const S3 = await mk('شحنة اختبار P9 — واجهة الجوال')
  // شحنة قديمة (قبل الميزة) لعرض حالة «لم يُسجَّل»
  const legacyId = id('legacy'), legacyCode = 'CD-P9OLD' + RUN.slice(-3).toUpperCase()
  await db.prepare(`INSERT INTO shipments (id, code, office_id, client_name, client_phone, description, pieces, weight_per_piece, weight_kg, client_mode, client_rate, original_rate, client_total, extra_fees, client_total_final, traveler_name, status, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,now(),now())`).run(legacyId, legacyCode, ids.office, 'زبون قديم P9', '0551222222', 'شحنة قديمة P9', 1, 4, 4, 'per_piece', 100, 120, 100, '[]', 100, 'مسافر قديم', 'delivered')
  for (const st of ['china_office', 'china_airport', 'algeria_airport', 'customs', 'to_office', 'arrived_office']) await db.prepare('INSERT INTO tracking_stages (shipment_id, stage, status, done_at) VALUES (?,?,?,?)').run(legacyId, st, 'done', st === 'china_office' ? new Date().toISOString() : null)
  console.log(`\nشحنات الاختبار: S1=${S1.code} S2=${S2.code} S3=${S3.code} قديمة=${legacyCode}`)

  try {
    // ============ A) واجهة مكتب الصين — سطح المكتب ============
    console.log('\n===== A) مكتب الصين — سطح المكتب: تفاصيل، إضافة سلعة بلا توقيع، تسليم بتوقيع مباشر =====')
    await tabA.goto(`${BASE}/china?token=${tokens.mgr}`)
    await tabA.waitFor(`!!document.querySelector('.office-layout')`, 15000, 'china layout')
    await clickIn(tabA, 'السلع', { within: '.sidebar' })
    await waitRow(tabA, S1.code)
    await tabA.shot('01_china_goods_tab.png')

    // إضافة سلعة: لا واجهة توقيع
    await clickIn(tabA, 'إضافة سلعة', { within: '.sidebar' })
    await waitTopText(tabA, 'إضافة سلعة')
    const goodsModalText = await tabA.evaluate(`(${modalExpr}).innerText`)
    check('نموذج إضافة السلعة (وضع السلعة بمكتب الصين) لا يتضمن أي طلب توقيع', !/توقيع|إثبات استلام|QR/.test(goodsModalText), goodsModalText.replace(/\s+/g, ' ').slice(0, 120))
    await tabA.shot('02_add_goods_no_signature.png')
    await clickIn(tabA, 'إلغاء', { within: '__top__' })
    await sleep(400)

    // تفاصيل قبل الإثباتات
    await rowClick(tabA, S1.code)
    await waitTopText(tabA, 'سجل إثباتات الاستلام')
    const beforeText = await tabA.evaluate(`(${modalExpr}).innerText`)
    check('تفاصيل الشحنة تعرض قسم «سجل إثباتات الاستلام» بالحالات المعلّقة', beforeText.includes('سجل إثباتات الاستلام') && beforeText.includes('بانتظار توقيع المسافر') && beforeText.includes('بانتظار التسليم'))
    await tabA.shot('03_details_before_signatures.png')
    await clickIn(tabA, 'إغلاق', { within: '__top__' })
    await sleep(400)

    // توصيل السلعة ← توقيع مباشر
    await rowBtn(tabA, S1.code, 'توصيل السلعة')
    await waitTopText(tabA, 'توصيل السلعة')
    await tabA.evaluate(`(() => { const o = ${modalExpr}; const sels = [...o.querySelectorAll('select')]; const set = (el, v) => { const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; setter.call(el, v); el.dispatchEvent(new Event('change', { bubbles: true })); }; set(sels[0], ${JSON.stringify(ids.travelerRec)}); set(sels[2], 'per_piece'); const inp = o.querySelector('input[type=number]'); const iset = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; iset.call(inp, '60'); inp.dispatchEvent(new Event('input', { bubbles: true })); })()`)
    await sleep(250)
    await tabA.shot('04_deliver_modal.png')
    const deliverText = await tabA.evaluate(`(${modalExpr}).innerText`)
    check('نموذج توصيل السلعة يوضح إلزامية توقيع المسافر', deliverText.includes('يتطلب إتمام التسليم توقيع المسافر') && deliverText.includes('متابعة إلى التوقيع'))
    await clickIn(tabA, 'متابعة إلى التوقيع', { within: '__top__' })
    await tabA.waitFor(`[...document.querySelectorAll('.sig-canvas')].some(e => e.getClientRects().length)`, 8000, 'signature modal')
    const sigModalText = await tabA.evaluate(`(${modalExpr}).innerText`)
    check('نافذة التوقيع تعرض بيانات الشخص المطلوب توقيعه (المسافر) وطريقتي التوقيع', sigModalText.includes('مسافر اختبار P9') && sigModalText.includes('التوقيع على هاتف الموظف') && sigModalText.includes('التوقيع عبر QR Code'))
    await tabA.shot('05_signature_modal_device_desktop.png')
    await drawInPad(tabA)
    // مسح ثم إعادة الرسم (اختبار زر المسح)
    const confDisabledBefore = await tabA.evaluate(`!!document.querySelector('.sig-confirm')?.disabled`)
    check('زر تأكيد التوقيع يُفعَّل بعد الرسم', confDisabledBefore === false)
    await clickIn(tabA, 'مسح التوقيع', { within: '__top__' })
    const cleared = await tabA.evaluate(`(document.querySelector('.sig-placeholder') && document.querySelector('.sig-placeholder').getClientRects().length > 0) && document.querySelector('.sig-confirm').disabled`)
    check('زر «مسح التوقيع» يمسح الرسم ويعطّل التأكيد', cleared === true)
    await drawInPad(tabA)
    await clickIn(tabA, 'تأكيد التوقيع وإكمال العملية', { within: '__top__' })
    await waitTopText(tabA, 'تم استلام المسافر', 12000)
    const S1after = await waitShipment(S1.id, tokens.mgr, (x) => x.status === 'assigned' && x.evidence.length === 1 && x.evidence[0].operation === 'china_to_traveler' && x.evidence[0].method === 'device', 'S1 op1 device')
    check('تسليم الصين ← المسافر بالتوقيع المباشر من الواجهة نجح', S1after.status === 'assigned' && S1after.evidence.length === 1 && S1after.evidence[0].operation === 'china_to_traveler' && S1after.evidence[0].method === 'device')
    await tabA.shot('06_deliver_result_codes.png')
    // تحقق من صورة توقيع حقيقية (وليست فارغة)
    const ev1d = (await api('GET', `/api/evidence/${S1after.evidence[0].id}`, tokens.mgr)).data.evidence
    const sigBytes1 = Math.round((ev1d.signature_data_url || '').length * 0.75)
    check('صورة التوقيع المرسومة على اللوحة محفوظة فعليًا (حجم معقول)', ev1d.signature_data_url?.startsWith('data:image/png;base64,') && sigBytes1 > 800, `~${sigBytes1} بايت`)
    check('إثبات التسليم يحمل اسم المسافر والموظف المسؤول', ev1d.signer_name === 'مسافر اختبار P9' && ev1d.employee?.name === 'مدير اختبار P9')
    await clickIn(tabA, 'تم', { within: '__top__' })
    await sleep(400)
    await tabA.evaluate(`window.__mgrToken = ${JSON.stringify(tokens.mgr)}`)
    // إغلاق أي نافذة متبقية
    await tabA.evaluate(`(() => { [...document.querySelectorAll('.overlay .modal-head button')].forEach(b => { if (b.getClientRects().length) b.click() }) })()`)
    await sleep(300)

    // ============ B) مكتب الجزائر — استلام بتوقيع مباشر + تسليم للزبون بنائب ============
    console.log('\n===== B) مكتب الجزائر: استلام من المسافر + تسليم للزبون (نائب) بتوقيع مباشر =====')
    await tabA.goto(`${BASE}/algeria?token=${tokens.alg}`)
    await tabA.waitFor(`!!document.querySelector('.office-layout')`, 15000, 'algeria layout')
    await clickIn(tabA, 'شحنات قادمة', { within: '.sidebar' })
    await waitRow(tabA, S1.code)
    await rowBtn(tabA, S1.code, 'تم توصيل')
    await tabA.waitFor(`[...document.querySelectorAll('.sig-canvas')].some(e => e.getClientRects().length)`, 8000, 'arrival sig modal')
    const arrText = await tabA.evaluate(`(${modalExpr}).innerText`)
    check('نافذة استلام مكتب الجزائر تعرض بيانات المسافر المطلوب توقيعه', arrText.includes('استلام مكتب الجزائر من المسافر') && arrText.includes('مسافر اختبار P9'))
    await tabA.shot('07_algeria_confirm_modal.png')
    await drawInPad(tabA)
    await clickIn(tabA, 'تأكيد التوقيع وإكمال العملية', { within: '__top__' })
    const S1arr = await waitShipment(S1.id, tokens.alg, (x) => x.status === 'arrived' && x.evidence.length === 2 && x.evidence[1].operation === 'traveler_to_algeria' && x.evidence[1].method === 'device', 'S1 op2 device')
    check('استلام مكتب الجزائر من المسافر بالتوقيع المباشر نجح', S1arr.status === 'arrived' && S1arr.evidence.length === 2 && S1arr.evidence[1].operation === 'traveler_to_algeria' && S1arr.evidence[1].method === 'device')
    await sleep(900)
    await clickIn(tabA, 'شحنات قادمة', { within: '.sidebar' })
    await waitRowText(tabA, S1.code, 'تسليم للزبون', 15000)
    await rowBtn(tabA, S1.code, 'تسليم للزبون')
    await tabA.waitFor(`[...document.querySelectorAll('.sig-canvas')].some(e => e.getClientRects().length)`, 8000, 'delivery sig modal')
    await clickIn(tabA, 'شخص ينوب عنه', { within: '__top__' })
    await sleep(250)
    await tabA.evaluate(`(() => { const o = ${modalExpr}; const inputs = [...o.querySelectorAll('.sig-body input.input')]; const set = (el, v) => { const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); }; set(inputs[0], 'أحمد بن علي'); set(inputs[1], 'أخ'); set(inputs[2], '0770000000'); })()`)
    await sleep(250)
    const repText = await tabA.evaluate(`(${modalExpr}).innerText`)
    check('نموذج تسليم الزبون يعرض خيار النيابة واسم الزبون الأصلي', repText.includes('شخص ينوب عنه') && repText.includes('زبون اختبار P9') && repText.includes('صفة المستلم'))
    await tabA.shot('08_deliver_customer_representative.png')
    await drawInPad(tabA)
    await clickIn(tabA, 'تأكيد التوقيع وإكمال العملية', { within: '__top__' })
    const S1done = await waitShipment(S1.id, tokens.alg, (x) => x.status === 'delivered' && x.evidence.length === 3 && x.evidence[2].operation === 'algeria_to_customer' && x.evidence[2].signer_type === 'representative' && x.evidence[2].signer_name === 'أحمد بن علي' && x.evidence[2].signer_role === 'أخ', 'S1 op3 representative')
    check('التسليم النهائي للزبون (نائب) بالتوقيع المباشر نجح', S1done.status === 'delivered' && S1done.evidence.length === 3 && S1done.evidence[2].operation === 'algeria_to_customer' && S1done.evidence[2].signer_type === 'representative' && S1done.evidence[2].signer_name === 'أحمد بن علي' && S1done.evidence[2].signer_role === 'أخ', JSON.stringify({ st: S1done.status, ev: S1done.evidence.map((e) => ({ o: e.operation, t: e.signer_type, n: e.signer_name, r: e.signer_role })) }))
    await sleep(900)
    const algPageText = await tabA.evaluate(`document.body.innerText`)
    check('رسالة نجاح واضحة للموظف بعد التسليم', algPageText.includes('تم تسليم الشحنة للزبون مع إثبات التوقيع'))
    await tabA.shot('09_algeria_after_delivery.png')
    // أرشيف التسليم يحتوي الشحنة
    await clickIn(tabA, 'أرشيف التسليم', { within: '.sidebar' })
    await waitRow(tabA, S1.code)
    check('الشحنة انتقلت إلى أرشيف التسليم بعد التوقيع', true)

    // ============ C) سجل الإثباتات + عرض الإثبات + PDF/طباعة ============
    console.log('\n===== C) سجل الإثباتات، عرض الإثبات، PDF والطباعة =====')
    await tabA.goto(`${BASE}/china?token=${tokens.mgr}`)
    await tabA.waitFor(`!!document.querySelector('.office-layout')`, 15000, 'china layout 2')
    await clickIn(tabA, 'السلع', { within: '.sidebar' })
    await waitRow(tabA, S1.code)
    await rowClick(tabA, S1.code)
    await waitTopText(tabA, 'سجل إثباتات الاستلام')
    const evSecText = await tabA.evaluate(`(${modalExpr}).innerText`)
    const doneCount = await tabA.evaluate(`(${modalExpr}).querySelectorAll('.ev-row.done').length`)
    check('سجل إثباتات الاستلام يعرض 3 عمليات مكتملة', doneCount === 3 && evSecText.includes('استلام المسافر من مكتب الصين') && evSecText.includes('استلام مكتب الجزائر من المسافر') && evSecText.includes('استلام الزبون من مكتب الجزائر') && evSecText.includes('أحمد بن علي'))
    await tabA.evaluate(`(${modalExpr}).querySelector('.ev-section')?.scrollIntoView({ block: 'center' })`)
    await sleep(400)
    await tabA.shot('10_evidence_section_3_completed.png')

    const pdfs = []
    const evLabels = ['تسليم مكتب الصين إلى المسافر', 'استلام مكتب الجزائر من المسافر', 'تسليم مكتب الجزائر إلى الزبون']
    for (let i = 0; i < 3; i++) {
      // فتح الإثبات رقم i
      await tabA.evaluate(`(() => { const items = [...(${modalExpr}).querySelectorAll('.ev-item')]; const b = items[${i}]?.querySelector('button'); if (b) b.click(); })()`)
      await tabA.waitFor(`[...document.querySelectorAll('.evidence-print-portal .proof-sheet')].some(e => e.getClientRects().length && document.querySelector('.proof-sig-img'))`, 12000, 'evidence modal ' + (i + 1))
      await tabA.waitFor(`(() => { const img = document.querySelector('.proof-sig-img'); return img && img.complete && img.naturalWidth > 0; })()`, 8000, 'signature image ' + (i + 1))
      const proofText = await tabA.evaluate(`document.querySelector('.evidence-print-portal .proof-sheet').innerText`)
      const proofImgOk = await tabA.evaluate(`(() => { const img = document.querySelector('.proof-sig-img'); return img && img.complete && img.naturalWidth > 100; })()`)
      check(`PDF/إثبات ${i + 1}: يحتوي هوية المكتب ورقم الشحنة ونوع العملية وبيانات الموقّع والتوقيع والموظف`, proofText.includes('مكتب اختبار P9') && proofText.includes(S1.code) && proofText.includes(evLabels[i]) && proofText.includes('التوقيع') && proofText.includes('الموظف المسؤول') && proofImgOk)
      if (i === 0) await tabA.shot('11_evidence_modal_op1.png')
      if (i === 2) {
        await tabA.shot('13_evidence_modal_op3_representative.png')
        check('إثبات نائب الزبون يعرض الاسم والصفة والنيابة عن الزبون', proofText.includes('أحمد بن علي') && proofText.includes('أخ') && proofText.includes('نائب عن الزبون') && proofText.includes('زبون اختبار P9'))
      }
      // اختبار زر الطباعة (استبدال window.print مؤقتًا)
      await tabA.evaluate(`window.__printed = 0; window.print = () => { window.__printed++ }`)
      await clickIn(tabA, 'طباعة / حفظ PDF', { within: '.evidence-print-portal' })
      await sleep(200)
      const printed = await tabA.evaluate(`window.__printed`)
      check(`زر الطباعة/حفظ PDF يعمل — إثبات ${i + 1}`, printed === 1, `__printed=${printed}`)
      if (i === 0) {
        // لقطة تخطيط الطباعة (وسائط print) ثم إزالة المحاكاة حتى يُطبَّق نمط الطباعة في PDF
        await tabA.send('Emulation.setEmulatedMedia', { media: 'print' })
        await sleep(400)
        await tabA.shotElement('12_proof_print_layout.png', '.evidence-print-portal .proof-sheet')
        await tabA.send('Emulation.setEmulatedMedia', { media: '' })
        await sleep(300)
      }
      // PDF فعلي
      const pdfFile = await tabA.pdf(`ChinaDz_Phase9_Proof_OP${i + 1}.pdf`)
      const info = pdfInfo(fs.readFileSync(pdfFile))
      pdfs.push({ i: i + 1, ...info, file: path.basename(pdfFile) })
      check(`PDF إثبات ${i + 1}: صفحة A4 واحدة وبها صور (شعار + توقيع)`, info.pages === 1 && info.box && Math.abs(info.box[2] - 595.3) < 3 && Math.abs(info.box[3] - 841.9) < 3 && info.images >= 2 && info.bytes > 20000, JSON.stringify(info))
      // إغلاق نافذة الإثبات
      await clickIn(tabA, 'إغلاق', { within: '.evidence-print-portal' })
      await sleep(500)
    }
    check('تم اختبار PDF/طباعة الإثباتات الثلاثة', pdfs.length === 3)
    await clickIn(tabA, 'إغلاق', { within: '__top__' })
    await sleep(400)

    // ============ D) QR: تسليم المسافر (جوال) + استلام المكتب (حاسوب) ============
    console.log('\n===== D) QR Code: صفحة التوقيع على الجوال ثم على الحاسوب =====')
    await clickIn(tabA, 'السلع', { within: '.sidebar' })
    await waitRow(tabA, S2.code)
    await rowBtn(tabA, S2.code, 'توصيل السلعة')
    await waitTopText(tabA, 'توصيل السلعة')
    await tabA.evaluate(`(() => { const o = ${modalExpr}; const sels = [...o.querySelectorAll('select')]; const set = (el, v) => { const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; setter.call(el, v); el.dispatchEvent(new Event('change', { bubbles: true })); }; set(sels[0], ${JSON.stringify(ids.travelerRec)}); set(sels[2], 'per_piece'); const inp = o.querySelector('input[type=number]'); const iset = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; iset.call(inp, '60'); inp.dispatchEvent(new Event('input', { bubbles: true })); })()`)
    await sleep(250)
    await clickIn(tabA, 'متابعة إلى التوقيع', { within: '__top__' })
    await tabA.waitFor(`[...document.querySelectorAll('.sig-canvas')].some(e => e.getClientRects().length)`, 8000, 'qr sig modal')
    await clickIn(tabA, 'التوقيع عبر QR Code', { within: '__top__' })
    await tabA.waitFor(`(() => { const img = document.querySelector('.sig-qr-img'); return img && img.complete && img.naturalWidth > 100 && !!document.querySelector('.sig-qr-link'); })()`, 12000, 'qr image')
    const qrUrl = await tabA.evaluate(`document.querySelector('.sig-qr-link').textContent.trim()`)
    const timerText = await tabA.evaluate(`document.querySelector('.sig-qr-timer')?.innerText || ''`)
    check('نافذة QR تعرض رمزًا ورابطًا ومؤقّت صلاحية', qrUrl.startsWith('http') && timerText.includes('صالح لمدة'), `${qrUrl} | ${timerText}`)
    await tabA.shot('14_qr_modal_desktop.png')

    // تبويب ثانٍ: جوال — صفحة التوقيع العامة
    const tabB = new CdpPage(await newTab(), 'signer')
    await tabB.connect()
    await tabB.viewport(390, 844, true, true)
    await tabB.goto(qrUrl)
    await tabB.waitFor(`!!document.querySelector('.sign-card')`, 12000, 'sign page mobile')
    const signText = await tabB.evaluate(`document.body.innerText`)
    check('صفحة QR على الجوال: بسيطة وتعرض اسم المكتب والعملية ورقم الشحنة', signText.includes('مكتب اختبار P9') && signText.includes('استلام المسافر من مكتب الصين') && signText.includes(S2.code))
    check('صفحة QR لا تعرض أي معلومات حساسة (زبون/هاتف/أسعار)', !signText.includes('زبون اختبار P9') && !signText.includes('0550000000') && !signText.includes('100') && !signText.includes('دج'))
    const nameVal = await tabB.evaluate(`document.querySelector('#sign-name')?.value || ''`)
    check('صفحة QR تملأ اسم المسافر مسبقًا (قابل للتعديل)', nameVal === 'مسافر اختبار P9', nameVal)
    await noOverflow(tabB, 'صفحة التوقيع — جوال', 390)
    check('صفحة التوقيع على الجوال لا تحتوي تسجيل دخول/كلمة مرور', !/تسجيل الدخول|كلمة المرور|تسجيل جديد/.test(signText))
    await tabB.shot('15_sign_page_mobile.png')
    const inkTouch = await drawInPad(tabB, { touch: true })
    const signBtnEnabled = await tabB.evaluate(`!document.querySelector('.sign-submit')?.disabled`)
    check('التوقيع بالإصبع (لمس) على الجوال يعمل ويفعّل زر الإرسال', inkTouch > 40 && signBtnEnabled, `ink=${inkTouch}`)
    await tabB.shot('16_sign_page_mobile_signed.png')
    await clickIn(tabB, 'إرسال التوقيع', { within: '.sign-card' })
    await tabB.waitFor(`document.querySelector('.sign-state') && document.body.innerText.includes('تم إرسال توقيعك بنجاح')`, 12000, 'sign success mobile')
    check('صفحة QR تعرض رسالة نجاح واضحة بعد الإرسال', true)
    await tabB.shot('17_sign_page_success_mobile.png')
    const S2after1 = await waitShipment(S2.id, tokens.mgr, (x) => x.status === 'assigned' && x.evidence.length === 1 && x.evidence[0].method === 'qr', 'S2 op1 qr')
    check('توقيع QR من الجوال أكمل تسليم المسافر وحفظ الإثبات (method=qr)', S2after1.status === 'assigned' && S2after1.evidence.length === 1 && S2after1.evidence[0].method === 'qr')
    // الموظف يرى النجاح (النافذة تُغلق وتظهر نتيجة الكودين)
    await tabA.waitFor(`(() => { const o = [...document.querySelectorAll('.overlay')].filter(e => e.getClientRects().length).pop(); return !!o && (o.innerText || '').includes('تم استلام المسافر'); })()`, 12000, 'staff qr success')
    check('الموظف يرى رسالة تؤكد نجاح توقيع QR', true)
    await tabA.shot('18_qr_result_staff.png')
    await clickIn(tabA, 'تم', { within: '__top__' })
    await sleep(400)

    // استلام مكتب الجزائر عبر QR — صفحة التوقيع على الحاسوب
    await tabA.goto(`${BASE}/algeria?token=${tokens.alg}`)
    await tabA.waitFor(`!!document.querySelector('.office-layout')`, 15000, 'algeria layout 2')
    await clickIn(tabA, 'شحنات قادمة', { within: '.sidebar' })
    await waitRow(tabA, S2.code)
    await rowBtn(tabA, S2.code, 'تم توصيل')
    await tabA.waitFor(`[...document.querySelectorAll('.sig-canvas')].some(e => e.getClientRects().length)`, 8000, 'arrival qr modal')
    await clickIn(tabA, 'التوقيع عبر QR Code', { within: '__top__' })
    await tabA.waitFor(`(() => { const img = document.querySelector('.sig-qr-img'); return img && img.complete && img.naturalWidth > 100 && !!document.querySelector('.sig-qr-link'); })()`, 12000, 'qr image 2')
    const qrUrl2 = await tabA.evaluate(`document.querySelector('.sig-qr-link').textContent.trim()`)
    await tabB.viewport(1366, 900, false, false)
    await tabB.goto(qrUrl2)
    await tabB.waitFor(`!!document.querySelector('.sign-card')`, 12000, 'sign page desktop')
    check('صفحة التوقيع متجاوبة على الحاسوب (سطح مكتب)', await tabB.evaluate(`window.innerWidth > 1000 && document.querySelector('.sign-wrap').getBoundingClientRect().width <= 600`))
    await noOverflow(tabB, 'صفحة التوقيع — حاسوب', 1366)
    await tabB.shot('19_sign_page_desktop.png')
    await drawInPad(tabB)
    await tabB.shot('20_sign_page_desktop_signed.png')
    await clickIn(tabB, 'إرسال التوقيع', { within: '.sign-card' })
    await tabB.waitFor(`document.querySelector('.sign-state') && document.body.innerText.includes('تم إرسال توقيعك بنجاح')`, 12000, 'sign success desktop')
    const S2after2 = await waitShipment(S2.id, tokens.alg, (x) => x.status === 'arrived' && x.evidence.length === 2 && x.evidence[1].operation === 'traveler_to_algeria' && x.evidence[1].method === 'qr', 'S2 op2 qr')
    check('توقيع QR من الحاسوب أكمل استلام مكتب الجزائر', S2after2.status === 'arrived' && S2after2.evidence.length === 2 && S2after2.evidence[1].operation === 'traveler_to_algeria' && S2after2.evidence[1].method === 'qr')
    // تسليم الزبون بالتوقيع المباشر
    await sleep(1000)
    await clickIn(tabA, 'شحنات قادمة', { within: '.sidebar' })
    await waitRowText(tabA, S2.code, 'تسليم للزبون', 15000)
    await rowBtn(tabA, S2.code, 'تسليم للزبون')
    await tabA.waitFor(`[...document.querySelectorAll('.sig-canvas')].some(e => e.getClientRects().length)`, 8000, 'deliver S2 modal')
    await drawInPad(tabA)
    await clickIn(tabA, 'تأكيد التوقيع وإكمال العملية', { within: '__top__' })
    const S2done = await waitShipment(S2.id, tokens.alg, (x) => x.status === 'delivered' && x.evidence.length === 3 && x.evidence.map((e) => e.method).join(',') === 'qr,qr,device', 'S2 op3 device')
    check('شحنة QR: 3 إثباتات مستقلة (qr + qr + device) وحالة تم التسليم', S2done.status === 'delivered' && S2done.evidence.length === 3 && S2done.evidence.map((e) => e.method).join(',') === 'qr,qr,device')
    await sleep(800)
    await tabA.shot('21_qr_flow_after_delivery.png')

    // ============ E) واجهة الجوال للموظف + سجل الإثباتات على الجوال ============
    console.log('\n===== E) واجهة الجوال: موظف يستخدم التوقيع + سجل الإثباتات =====')
    const tabM = new CdpPage(await newTab(), 'staff-mobile')
    await tabM.connect()
    await tabM.viewport(390, 844, true, true)
    await tabM.goto(`${BASE}/china?token=${tokens.mgr}`)
    await tabM.waitFor(`!!document.querySelector('.office-layout')`, 15000, 'china mobile')
    await clickIn(tabM, 'السلع', { within: '.sidebar' })
    await waitRow(tabM, S3.code)
    await noOverflow(tabM, 'قائمة السلع — جوال', 390)
    await rowBtn(tabM, S3.code, 'توصيل السلعة')
    await waitTopText(tabM, 'توصيل السلعة')
    await tabM.shot('22_mobile_deliver_modal.png')
    await tabM.evaluate(`(() => { const o = ${modalExpr}; const sels = [...o.querySelectorAll('select')]; const set = (el, v) => { const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; setter.call(el, v); el.dispatchEvent(new Event('change', { bubbles: true })); }; set(sels[0], ${JSON.stringify(ids.travelerRec)}); set(sels[2], 'per_piece'); const inp = o.querySelector('input[type=number]'); const iset = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; iset.call(inp, '60'); inp.dispatchEvent(new Event('input', { bubbles: true })); })()`)
    await sleep(250)
    await clickIn(tabM, 'متابعة إلى التوقيع', { within: '__top__' })
    await tabM.waitFor(`[...document.querySelectorAll('.sig-canvas')].some(e => e.getClientRects().length)`, 8000, 'mobile sig modal')
    await noOverflow(tabM, 'نافذة التوقيع — جوال', 390)
    const padWidth = await tabM.evaluate(`(() => { const c = [...document.querySelectorAll('.sig-canvas')].filter(e => e.getClientRects().length).pop(); return c ? Math.round(c.getBoundingClientRect().width) : 0; })()`)
    check('مساحة التوقيع كبيرة على الجوال (عرض كامل)', padWidth >= 300, `width=${padWidth}px`)
    // تأكيد أن مساحة التوقيع كبيرة وسهلة
    await tabM.evaluate(`(() => { const c = [...document.querySelectorAll('.sig-canvas')].filter(e => e.getClientRects().length).pop(); c?.scrollIntoView({ block: 'center' }); })()`)
    await sleep(350)
    await tabM.shot('23_mobile_signature_modal_device.png')
    await clickIn(tabM, 'التوقيع عبر QR Code', { within: '__top__' })
    await tabM.waitFor(`(() => { const img = document.querySelector('.sig-qr-img'); return img && img.complete && img.naturalWidth > 100; })()`, 12000, 'mobile qr image')
    await noOverflow(tabM, 'نافذة QR — جوال', 390)
    await tabM.shot('24_mobile_qr_modal.png')
    await clickIn(tabM, 'إلغاء الرمز', { within: '__top__' })
    await tabM.waitFor(`(() => { const o = [...document.querySelectorAll('.overlay')].filter(e => e.getClientRects().length).pop(); return !!o && (o.innerText || '').includes('تم إلغاء رمز QR'); })()`, 8000, 'qr cancelled state')
    const cancelPanel = await tabM.evaluate(`(${modalExpr}).innerText`)
    check('إلغاء رمز QR من واجهة الجوال يعرض حالة الإلغاء مع خيار إنشاء رمز جديد', cancelPanel.includes('تم إلغاء رمز QR') && cancelPanel.includes('إنشاء رمز جديد') && !cancelPanel.includes('صالح لمدة'))
    await tabM.evaluate(`(() => { [...document.querySelectorAll('.overlay .modal-head button')].forEach(b => { if (b.getClientRects().length) b.click() }) })()`)
    await sleep(400)

    // سجل الإثباتات على الجوال (شحنة S1 في أرشيف مكتب الجزائر)
    await tabM.goto(`${BASE}/algeria?token=${tokens.alg}`)
    await tabM.waitFor(`!!document.querySelector('.office-layout')`, 15000, 'algeria mobile')
    await clickIn(tabM, 'أرشيف التسليم', { within: '.sidebar' })
    await waitRow(tabM, S1.code)
    await rowClick(tabM, S1.code)
    await waitTopText(tabM, 'سجل إثباتات الاستلام')
    await tabM.evaluate(`(${modalExpr}).querySelector('.ev-section')?.scrollIntoView({ block: 'start' })`)
    await sleep(450)
    await noOverflow(tabM, 'تفاصيل الشحنة وسجل الإثباتات — جوال', 390)
    await tabM.shot('25_mobile_evidence_section.png')
    await clickIn(tabM, 'إغلاق', { within: '__top__' })
    await sleep(400)

    // ============ F) شحنة قديمة (بدون إثباتات) ============
    await tabA.viewport(1440, 1000, false, false)
    await tabA.goto(`${BASE}/china?token=${tokens.mgr}`)
    await tabA.waitFor(`!!document.querySelector('.office-layout')`, 15000, 'china desktop legacy')
    await clickIn(tabA, 'السلع', { within: '.sidebar' })
    await waitRow(tabA, legacyCode)
    await rowClick(tabA, legacyCode)
    await waitTopText(tabA, 'سجل إثباتات الاستلام')
    const legacyText = await tabA.evaluate(`(${modalExpr}).innerText`)
    check('الشحنة القديمة تعرض حالة «لم يُسجَّل (عملية سابقة)» دون كسر الواجهة', legacyText.includes('لم يُسجَّل (عملية سابقة)') && legacyText.includes('عملية تمت قبل تفعيل نظام التوقيع'))
    await tabA.evaluate(`(${modalExpr}).querySelector('.ev-section')?.scrollIntoView({ block: 'center' })`)
    await sleep(350)
    await tabA.shot('26_legacy_evidence_section.png')
    await clickIn(tabA, 'إغلاق', { within: '__top__' })
    await sleep(300)

    // ============ أخطاء المتصفح ============
    const realErrors = browserErrors.filter((e) => !/favicon|ResizeObserver/.test(e))
    const realBad = badResponses.filter((b) => !/\/api\/sign\/.*(409|410|404)|cancel/.test(b))
    check('لا أخطاء JavaScript في المتصفح خلال الجلسة', realErrors.length === 0, realErrors.slice(0, 4).join(' | '))
    check('لا استجابات HTTP غير متوقعة (>=400) في الواجهة', realBad.length === 0, realBad.slice(0, 4).join(' | '))
  } finally {
    try { await new Promise((r) => server.close(r)) } catch {}
    killChrome()
    await sleep(500)
    await cleanup()
    const cnt = { offices: (await db.prepare('SELECT COUNT(*)::int c FROM offices').get()).c, evidence: (await db.prepare('SELECT COUNT(*)::int c FROM evidence').get()).c, sigreq: (await db.prepare('SELECT COUNT(*)::int c FROM signature_requests').get()).c, shipments: (await db.prepare('SELECT COUNT(*)::int c FROM shipments').get()).c }
    check('تنظيف بيانات الاختبار (لا بقايا)', cnt.evidence === 0 && cnt.sigreq === 0 && cnt.offices === 4 && cnt.shipments === 11, JSON.stringify(cnt))
  }
  console.log(`\n================ الخلاصة ================`)
  console.log(`نجح: ${results.filter((r) => r.ok).length} / ${results.length} — فشل: ${failures}`)
  if (failures) results.filter((r) => !r.ok).forEach((r) => console.log(`  ❌ ${r.name}${r.detail ? ' — ' + r.detail : ''}`))
  fs.writeFileSync(path.join(WS, 'p9-ui-test-results.json'), JSON.stringify({ at: new Date().toISOString(), total: results.length, failed: failures, results }, null, 2))
  process.exit(failures ? 1 : 0)
}

main().catch(async (e) => {
  console.error('FATAL:', e)
  killChrome()
  try { await cleanup() } catch {}
  process.exit(2)
})
