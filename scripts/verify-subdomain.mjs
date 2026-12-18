// التحقق الفعلي من نطاق فرعي بعد إعداد Wildcard Domain في Vercel و DNS
// الاستخدام:
//   node scripts/verify-subdomain.mjs <slug> [--code CD-XXXXXXXX] [--other CD-YYYYYYYY]
// مثال:
//   node scripts/verify-subdomain.mjs alpha-cargo --code CD-AB12CD34 --other CD-ZZ99ZZ99
import dns from 'node:dns/promises'
import tls from 'node:tls'

const ROOT = 'chinadz.shop'
const args = process.argv.slice(2)
const slug = (args[0] || '').trim().toLowerCase()
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? (args[i + 1] || '') : '' }
const code = opt('--code')
const other = opt('--other')

if (!slug || !/^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(slug)) {
  console.error('الاستخدام: node scripts/verify-subdomain.mjs <slug> [--code CD-XXXXXXXX] [--other CD-YYYYYYYY]')
  process.exit(2)
}

const host = `${slug}.${ROOT}`
let failures = 0
const ok = (name, cond, detail = '') => {
  if (cond) console.log(`  ✅ ${name}${detail ? ' — ' + detail : ''}`)
  else { failures++; console.log(`  ❌ ${name}${detail ? ' — ' + detail : ''}`) }
}

function checkTls(h) {
  return new Promise((resolve) => {
    const sock = tls.connect({ host: h, port: 443, servername: h, timeout: 12000 }, () => {
      const cert = sock.getPeerCertificate() || {}
      resolve({
        authorized: sock.authorized,
        authError: sock.authorizationError ? String(sock.authorizationError) : null,
        cn: cert.subject?.CN || '',
        issuer: cert.issuer?.O || cert.issuer?.CN || '',
        san: cert.subjectaltname || '',
        valid_to: cert.valid_to || ''
      })
      sock.end()
    })
    sock.on('error', (e) => resolve({ error: e.code || e.message }))
    sock.on('timeout', () => { sock.destroy(); resolve({ error: 'timeout' }) })
  })
}

async function getJson(url) {
  try {
    const r = await fetch(url, { headers: { 'x-subdomain-verify': '1' } })
    const text = await r.text()
    let json = null
    try { json = JSON.parse(text) } catch {}
    return { status: r.status, json, text }
  } catch (e) {
    return { status: 0, error: e.cause?.code || e.message }
  }
}

console.log(`\n=== فحص النطاق الفرعي: ${host} ===`)

// 1) DNS
let dnsOk = false
try {
  const [a4, a6, cn] = await Promise.all([
    dns.resolve4(host).catch(() => []),
    dns.resolve6(host).catch(() => []),
    dns.resolveCname(host).catch(() => [])
  ])
  dnsOk = a4.length + a6.length + cn.length > 0
  console.log('1) DNS:', JSON.stringify({ A: a4, AAAA: a6, CNAME: cn }))
  ok('النطاق الفرعي يُحلّ عبر DNS', dnsOk)
} catch (e) {
  console.log('1) DNS: فشل —', e.message)
  ok('النطاق الفرعي يُحلّ عبر DNS', false)
}

// 2) TLS
const t = await checkTls(host)
console.log('2) TLS:', JSON.stringify(t))
if (t.error) {
  ok('اتصال TLS ناجح', false, t.error)
} else {
  ok('شهادة SSL موثوقة (بدون أخطاء)', !!t.authorized, t.authError || 'authorized=true')
  ok('الشهادة تغطي النطاق الفرعي', String(t.san).includes(host) || String(t.san).includes('*.' + ROOT), `SAN=${t.san}`)
  console.log(`   المُصدِر: ${t.issuer} | صالحة حتى: ${t.valid_to}`)
}

// 3) HTTPS + هوية المكتب
const pub = await getJson(`https://${host}/api/public/office`)
console.log('3) /api/public/office:', JSON.stringify({ status: pub.status, office: pub.json?.office?.name, subdomain: pub.json?.subdomain }))
ok('HTTPS يعمل ويعيد 200', pub.status === 200, pub.error || `status=${pub.status}`)
ok('النطاق يشير إلى المكتب الصحيح', pub.json?.subdomain === slug && !!pub.json?.office?.name, `subdomain=${pub.json?.subdomain} | office=${pub.json?.office?.name}`)

// 4) التتبع (اختياري)
if (code) {
  const tr = await getJson(`https://${host}/api/tracking/${encodeURIComponent(code)}`)
  console.log('4) تتبع كود المكتب:', JSON.stringify({ status: tr.status, code: tr.json?.shipment?.code, office: tr.json?.shipment?.office?.name }))
  ok('تتبع شحنة المكتب من نطاقه', tr.status === 200 && tr.json?.shipment?.code === code, tr.error || `status=${tr.status}`)
}
if (other) {
  const x = await getJson(`https://${host}/api/tracking/${encodeURIComponent(other)}`)
  console.log('5) تتبع كود مكتب آخر:', JSON.stringify({ status: x.status, error: x.json?.error }))
  ok('منع عرض شحنة مكتب آخر (404)', x.status === 404, x.error || `status=${x.status}`)
}

// 6) الموقع الرئيسي
const h = await getJson(`https://www.${ROOT}/api/health`)
const mainPub = await getJson(`https://www.${ROOT}/api/public/office`)
console.log('6) www:', JSON.stringify({ health: h.status, publicOffice: mainPub.json }))
ok('www.chinadz.shop يعمل', h.status === 200 && h.json?.ok === true)
ok('www لا يعرّف مكتبًا (office:null)', mainPub.status === 200 && mainPub.json?.office === null)

console.log(failures === 0 ? `\n✅ النطاق ${host} يعمل بالكامل (HTTPS + العزل + الهوية).` : `\n❌ فشل ${failures} فحص — راجع الإعدادات أعلاه.`)
process.exit(failures === 0 ? 0 : 1)
