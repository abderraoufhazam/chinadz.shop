import crypto from 'node:crypto'
import https from 'node:https'
import dns from 'node:dns/promises'
const uid = () => crypto.randomUUID()
const { db } = await import('./server/db.js')

let pass = 0, fail = 0
const T = (n, c, e = '') => { c ? (pass++, console.log('  ✅', n)) : (fail++, console.log('  ❌', n, e)) }

// استعلام HTTPS مع DNS مباشر (لتجاوز كاش النظام المحلي)
function hreq(host, path, { headers = {} } = {}) {
  return new Promise((resolve) => {
    const r = https.request({
      host, servername: host, path, method: 'GET', timeout: 20000,
      headers: { Host: host, ...headers },
      lookup: (h, opts, cb) => {
        dns.resolve4(h)
          .then((ips) => {
            if (opts && opts.all) return cb(null, ips.map((address) => ({ address, family: 4 })))
            return cb(null, ips[0], 4)
          })
          .catch((e) => cb(e))
      }
    }, (resp) => {
      let d = ''
      resp.on('data', (c) => (d += c))
      resp.on('end', () => {
        let j = null; try { j = JSON.parse(d) } catch {}
        const cert = resp.socket?.getPeerCertificate?.() || {}
        resolve({ status: resp.statusCode, d, j, san: cert.subjectaltname || '', issuer: cert.issuer?.O || '', authorized: resp.socket?.authorized })
      })
    })
    r.on('error', (e) => resolve({ error: e.code || e.message }))
    r.on('timeout', () => { r.destroy(); resolve({ error: 'timeout' }) })
    r.end()
  })
}

const A = uid(), B = uid(), sA = uid(), sB = uid()
const codeA = 'CD-DEMO8A01', codeB = 'CD-DEMO8B02'
const slugA = 'demo-p8', slugB = 'demo-p8-b'
const hostA = `${slugA}.chinadz.shop`, hostB = `${slugB}.chinadz.shop`

try {
  // تنظيف أي بقايا اختبار سابقة
  for (const old of (await db.prepare("SELECT id FROM offices WHERE name IN ('Demo P8','Demo P8 B')").all())) {
    await db.prepare('DELETE FROM tracking_stages WHERE shipment_id IN (SELECT id FROM shipments WHERE office_id=?)').run(old.id)
    await db.prepare('DELETE FROM shipments WHERE office_id=?').run(old.id)
    await db.prepare('DELETE FROM users WHERE office_id=?').run(old.id)
    await db.prepare('DELETE FROM offices WHERE id=?').run(old.id)
  }
  // بيانات اختبار مؤقتة (لا تمس أي مكتب حقيقي)
  await db.prepare("INSERT INTO offices (id, name, status, subdomain, brand_primary, brand_secondary, brand_welcome, brand_show_contact, phone, brand_whatsapp, brand_address) VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(A, 'Demo P8', 'active', slugA, '#0ea5e9', '#14b8a6', 'مرحبًا بكم في Demo P8 — شحن آمن', true, '0555111000', '213555111000', 'عنوان تجريبي — الجزائر العاصمة')
  await db.prepare("INSERT INTO offices (id, name, status, subdomain, brand_primary, brand_secondary, brand_welcome, brand_show_contact) VALUES (?,?,?,?,?,?,?,?)").run(B, 'Demo P8 B', 'active', slugB, '#7c3aed', '#ec4899', 'أهلًا بكم في Demo P8 B', false)
  await db.prepare("INSERT INTO shipments (id, office_id, code, description, status, client_name, client_phone, client_total_final, pieces, weight_kg, traveler_name, traveler_total) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").run(sA, A, codeA, 'شحنة تجريبية A', 'delivered', 'زبون A', '0555000001', 9000, 2, 6, 'مسافر A', 3000)
  await db.prepare("INSERT INTO shipments (id, office_id, code, description, status, client_name, client_phone, client_total_final, pieces, weight_kg, traveler_name, traveler_total) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").run(sB, B, codeB, 'شحنة تجريبية B', 'delivered', 'زبون B', '0555000002', 11000, 3, 9, 'مسافر B', 4000)
  for (const st of ['china_office', 'china_airport', 'algeria_airport', 'to_office', 'arrived_office']) {
    await db.prepare("INSERT INTO tracking_stages (shipment_id, stage, status, done_at) VALUES (?,?,?,?)").run(sA, st, 'done', new Date().toISOString())
    await db.prepare("INSERT INTO tracking_stages (shipment_id, stage, status, done_at) VALUES (?,?,?,?)").run(sB, st, 'done', new Date().toISOString())
  }
  await new Promise((r) => setTimeout(r, 4000))

  console.log('=== 1) HTTPS حقيقي + الشهادة ===')
  const pubA = await hreq(hostA, '/api/public/office')
  console.log('  cert:', JSON.stringify({ san: pubA.san, issuer: pubA.issuer, authorized: pubA.authorized }))
  T('شهادة Wildcard تغطي النطاقين (*.chinadz.shop)', String(pubA.san).includes('*.chinadz.shop') && pubA.authorized !== false, pubA.san || pubA.error)
  T('HTTPS: /api/public/office لنطاق A → 200', pubA.status === 200 && pubA.j?.subdomain === slugA && pubA.j?.office?.name === 'Demo P8', pubA.error || `status=${pubA.status} ${pubA.d?.slice(0,120)}`)
  T('هوية A صحيحة (ألوان/ترحيب/تواصل)', pubA.j?.office?.primary === '#0ea5e9' && pubA.j?.office?.welcome?.includes('Demo P8') && pubA.j?.office?.contact?.phone === '0555111000')
  const pubB = await hreq(hostB, '/api/public/office')
  T('HTTPS: نطاق B → هوية B (وتواصل مخفي)', pubB.status === 200 && pubB.j?.office?.name === 'Demo P8 B' && pubB.j?.office?.primary === '#7c3aed' && pubB.j?.office?.contact === null, pubB.error || `status=${pubB.status}`)

  console.log('=== 2) التتبع والعزل على HTTPS ===')
  const trA_A = await hreq(hostA, `/api/tracking/${codeA}`)
  T('تتبع شحنة A من نطاق A → 200', trA_A.status === 200 && trA_A.j?.shipment?.code === codeA && trA_A.j?.shipment?.office?.name === 'Demo P8', trA_A.error || `status=${trA_A.status}`)
  const trB_A = await hreq(hostA, `/api/tracking/${codeB}`)
  T('منع شحنة B من نطاق A → 404 (لا تسريب)', trB_A.status === 404 && !trB_A.d.includes('Demo P8 B'), trB_A.error || `status=${trB_A.status}`)
  const trB_B = await hreq(hostB, `/api/tracking/${codeB}`)
  T('تتبع شحنة B من نطاق B → 200', trB_B.status === 200 && trB_B.j?.shipment?.code === codeB, trB_B.error || `status=${trB_B.status}`)
  const trA_B = await hreq(hostB, `/api/tracking/${codeA}`)
  T('منع شحنة A من نطاق B → 404', trA_B.status === 404, trA_B.error || `status=${trA_B.status}`)

  console.log('=== 3) التلاعب بالترويسات (على HTTPS حقيقي) ===')
  const xfh = await hreq(hostA, `/api/tracking/${codeB}`, { headers: { 'X-Forwarded-Host': hostB } })
  T('X-Forwarded-Host لا يتجاوز Host → 404', xfh.status === 404, `status=${xfh.status}`)
  const xoid = await hreq(hostA, `/api/tracking/${codeB}`, { headers: { 'X-Office-Id': B, 'X-Office': B } })
  T('X-Office-Id لا يُقبل → 404', xoid.status === 404, `status=${xoid.status}`)
  const q = await hreq(hostA, `/api/tracking/${codeB}?office_id=${B}`)
  T('office_id في query لا يُقبل → 404', q.status === 404, `status=${q.status}`)

  console.log('=== 4) حارس API على HTTPS ===')
  T('نطاق A: /api/health → 200', (await hreq(hostA, '/api/health')).status === 200)
  T('نطاق A: /api/auth/me → 403', (await hreq(hostA, '/api/auth/me')).status === 403)
  T('نطاق A: /api/admin/offices → 403', (await hreq(hostA, '/api/admin/offices')).status === 403)
  T('نطاق A: /api/shipments → 403', (await hreq(hostA, '/api/shipments')).status === 403)
  T('نطاق A: /api/branding → 403', (await hreq(hostA, '/api/branding')).status === 403)

  console.log('=== 5) صفحات SPA والنطاقات غير المسجلة ===')
  const hA = await hreq(hostA, '/')
  T('نطاق A: / → 200 HTML', hA.status === 200 && hA.d.includes('<div id="root"'))
  const hT = await hreq(hostA, '/track')
  T('نطاق A: /track → 200 HTML', hT.status === 200 && hT.d.includes('<div id="root"'))
  const unk = await hreq('nope-xyz-999.chinadz.shop', '/api/public/office')
  T('نطاق غير مسجل: /api/public/office → 404 برسالة', unk.status === 404 && unk.j?.error?.includes('غير مسجل'), unk.error || `status=${unk.status}`)
  const unkRoot = await hreq('nope-xyz-999.chinadz.shop', '/')
  T('نطاق غير مسجل: / → 200 HTML (تعرض صفحة «غير مسجل» في الواجهة)', unkRoot.status === 200 && unkRoot.d.includes('<div id="root"'), unkRoot.error || `status=${unkRoot.status}`)

  console.log('=== 6) الموقع الرئيسي بلا تغيير ===')
  T('www: /api/health → 200', (await hreq('www.chinadz.shop', '/api/health')).status === 200)
  T('www: /api/public/office → office:null', (await hreq('www.chinadz.shop', '/api/public/office')).j?.office === null)
  T('www: تتبع شحنة A → 200 (التتبع العام مستمر)', (await hreq('www.chinadz.shop', `/api/tracking/${codeA}`)).status === 200)
  T('www: /track → 200 HTML', (await hreq('www.chinadz.shop', '/track')).status === 200)
} catch (e) {
  console.log('❌ استثناء:', e.message, e.stack?.split('\n')[1] || '')
} finally {
  console.log('=== النتيجة: ' + pass + ' ناجح / ' + fail + ' فاشل ===')
  console.log('TEMP_IDS=' + JSON.stringify({ A, B, sA, sB, codeA, codeB, slugA, slugB }))
  process.exit(fail > 0 ? 1 : 0)
}
