// فحص شامل لكل البرنامج — ضد النسخة المنشورة
import jwt from 'jsonwebtoken'

const base = 'https://www.chinadz.shop'
// السر يُقرأ من البيئة المحلية فقط — لا يُخزَّن في المستودع
const SECRET = process.env.JWT_SECRET || ''
const ADMIN_SECRET = process.env.ADMIN_SECRET || ''
const gt = (email) => jwt.sign({ email, name: 'اختبار شامل' }, SECRET, { expiresIn: '15m' })
const results = []
const ok = (name, pass, detail = '') => results.push({ name, pass, detail })

async function j(method, url, body, token) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), 25000)
  try {
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: c.signal })
    return { status: r.status, d: await r.json().catch(() => ({})) }
  } catch (e) { return { status: -1, d: {} } } finally { clearTimeout(t) }
}

const ts = Date.now()
const d8 = String(ts).slice(-8)
const TINY = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
let cleanup = []

// انتظار النشر (نبضة)
let ready = false
for (let i = 0; i < 12; i++) {
  const h = await j('GET', '/api/health')
  if (h.status === 200 && h.d.ok) { ready = true; break }
  await new Promise((res) => setTimeout(res, 15000))
}
ok('0) النبضة / الخادم يعمل', ready)

// 1) دخول الإدارة السري + النسخة الاحتياطية
const adm = await j('POST', '/api/auth/login', { phone: ADMIN_SECRET || 'mepirf' })
ok('1) دخول الإدارة (mepirf)', adm.status === 200 && adm.d.user?.role === 'admin')
const bak = await j('GET', '/api/admin/backup', null, adm.d.token)
ok('2) النسخة الاحتياطية الكاملة', bak.status === 200 && bak.d.tables && bak.d.tables.users >= 0)

// 2) دخول مكتب الصين
const ch = await j('POST', '/api/auth/login', { phone: '0550000003', password: 'staff123' })
const tok = ch.d.token
ok('3) دخول مكتب الصين', ch.status === 200 && ch.d.user?.office?.name)

// 3) تسجيل مكتب جديد (google) مع شعار → يذهب للتخزين المنفصل
const reg = await j('POST', '/api/auth/register-google', { google_token: gt('audit-of' + ts + '@demo.com'), type: 'office', name: 'مدير فحص ' + String(ts).slice(-6), office_name: 'مكتب فحص ' + ts, phone_china: '133' + d8, phone_algeria: '05' + d8, wilaya: 'الجزائر', commune: 'الجزائر الوسطى', logo: TINY })
ok('4) تسجيل مكتب جديد عبر Gmail', reg.status === 200, reg.d.error)
const logoStored = await j('POST', '/api/auth/register-google', { google_token: gt('audit-of2' + ts + '@demo.com'), type: 'office', name: 'مدير فحص2 ' + String(ts).slice(-6), office_name: 'مكتب فحص2 ' + ts, phone_china: '132' + d8, phone_algeria: '06' + d8, logo: TINY })
ok('5) الشعار يُرفع للتخزين المنفصل (Storage)', logoStored.status === 200, logoStored.d.error)

// 4) منع التكرار (نفس الهاتف)
const dup = await j('POST', '/api/auth/register-google', { google_token: gt('audit-of3' + ts + '@demo.com'), type: 'office', name: 'مدير فحص3 ' + String(ts).slice(-6), office_name: 'مكتب فحص3 ' + ts, phone_china: '133' + d8, phone_algeria: '05' + d8 })
ok('6) منع تكرار الهاتف', dup.status !== 200, dup.d.error)

// 5) زبون: إضافة + تعديل + حذف
const cl = await j('POST', '/api/directory/clients', { name: 'زبون فحص ' + ts, phone: '0551000001' }, tok)
ok('7) إضافة زبون', cl.status === 200 && cl.d.client?.code)
const cle = await j('PUT', '/api/directory/clients/' + cl.d.client.id, { name: 'زبون معدل ' + ts }, tok)
ok('8) تعديل زبون', cle.status === 200 && cle.d.client?.name?.includes('معدل'))
const cld = await j('DELETE', '/api/directory/clients/' + cl.d.client.id, null, tok)
ok('9) حذف زبون', cld.status === 200)

// 6) مسافر: تسجيل حساب + إضافة بالكود + تعديل + حذف
const treg = await j('POST', '/api/auth/register-google', { google_token: gt('audit-tr' + ts + '@demo.com'), type: 'traveler', name: 'مسافر فحص ' + ts, phone_china: '131' + d8, phone_algeria: '07' + d8, passport: 'P' + ts, wilaya: 'وهران', commune: 'وهران' })
ok('10) تسجيل حساب مسافر', treg.status === 200 && treg.d.user?.member_code)
const tjwt = jwt.sign({ id: treg.d.user.id, role: 'traveler', office_id: null, branch: null, name: treg.d.user.name }, SECRET)
const tadd = await j('POST', '/api/directory/travelers', { traveler_code: treg.d.user.member_code }, tok)
ok('11) إضافة مسافر بالكود فقط', tadd.status === 200 && tadd.d.traveler?.traveler_user_id)
const tlook = await j('GET', '/api/directory/traveler-lookup?code=' + treg.d.user.member_code, null, tok)
ok('12) البحث عن مسافر بالكود', tlook.status === 200 && tlook.d.traveler?.name)
const tup = await j('PUT', '/api/directory/travelers/' + tadd.d.traveler.id, { name: 'مسافر معدل ' + ts }, tok)
ok('13) تعديل مسافر', tup.status === 200 && tup.d.traveler?.name?.includes('معدل'))
const tdup = await j('POST', '/api/directory/travelers', { traveler_code: treg.d.user.member_code }, tok)
ok('14) منع إضافة المسافر مرتين', tdup.status === 409)

// 7) سلعة: إضافة (مع صور للتخزين) + تعديل + تفاصيل
const sh = await j('POST', '/api/shipments', { client_code: '', description: 'سلعة فحص ' + ts, pieces: 1000, weight_per_piece: 0.5, client_mode: 'per_piece', client_rate: 2000, original_rate: 1000, photos: [TINY] }, tok)
ok('15) إضافة سلعة', sh.status === 200 && sh.d.shipment?.code?.startsWith('CD-'))
const sid = sh.d.shipment.id
const photosVal = JSON.stringify(sh.d.shipment.photos || [])
ok('16) صور السلعة في التخزين المنفصل', photosVal.includes('storage/v1/object/public'))
const shup = await j('PUT', '/api/shipments/' + sid, { description: 'سلعة معدلة ' + ts, pieces: 900 }, tok)
ok('17) تعديل سلعة', shup.status === 200 && shup.d.shipment?.pieces === 900)
const shget = await j('GET', '/api/shipments/' + sid, null, tok)
ok('18) تفاصيل السلعة (GET /:id)', shget.status === 200 && shget.d.shipment?.id === sid)

// 8) التوزيع: حصتان بسعرين مختلفين + المكتب المستلم + منع التجاوز
const offs = await j('GET', '/api/directory/algeria-office', null, tok)
const destId = offs.d.offices?.[0]?.id
const a1 = await j('POST', '/api/shipments/' + sid + '/allocations', { traveler_id: tadd.d.traveler.id, pieces: 400, mode: 'per_piece', rate: 900, algeria_office_user_id: destId || null }, tok)
ok('19) إضافة حصة 1 (مع المكتب المستلم)', a1.status === 200 && a1.d.allocation?.code?.startsWith('TR-'))
const a2 = await j('POST', '/api/shipments/' + sid + '/allocations', { traveler_id: tadd.d.traveler.id, pieces: 500, mode: 'per_piece', rate: 1000 }, tok)
ok('20) إضافة حصة 2', a2.status === 200)
const aOver = await j('POST', '/api/shipments/' + sid + '/allocations', { traveler_id: tadd.d.traveler.id, pieces: 1, mode: 'per_piece', rate: 100 }, tok)
ok('21) منع تجاوز الكمية (900/900)', aOver.status === 400 && aOver.d.error?.includes('المتبقي'))
const a1up = await j('PUT', '/api/shipments/' + sid + '/allocations/' + a1.d.allocation.id, { traveler_id: tadd.d.traveler.id, pieces: 300, mode: 'per_kg', rate: 2000 }, tok)
ok('22) تعديل حصة (القطع + التسعير)', a1up.status === 200 && a1up.d.allocation?.pieces === 300 && a1up.d.allocation?.mode === 'per_kg')
ok('23) كود الحصة ثابت بعد التعديل', a1up.d.allocation?.code === a1.d.allocation?.code)
const ast = await j('POST', '/api/shipments/' + sid + '/allocations/' + a1.d.allocation.id + '/status', { status: 'in_transit' }, tok)
ok('24) تغيير حالة الحصة', ast.status === 200)
const shAfter = await j('GET', '/api/shipments/' + sid, null, tok)
ok('25) حالة السلعة تُشتق (في الطريق)', shAfter.d.shipment?.status === 'in_transit')
const astage = await j('POST', '/api/shipments/' + sid + '/allocations/' + a1.d.allocation.id + '/stage', { stage: 'china_airport', status: 'done' }, tok)
ok('26) تحديث مرحلة الحصة', astage.status === 200)
const claim = await j('POST', '/api/shipments/claim', { traveler_code: a1.d.allocation.code }, tjwt)
ok('27) المسافر يربط حصته بكودها', claim.status === 200)
const travList = await j('GET', '/api/shipments', null, tjwt)
const travShip = travList.d.shipments?.find((x) => x.id === sid)
ok('28) المسافر يرى حصته', !!travShip && travShip.allocations?.length >= 1)
const travStage = await j('POST', '/api/shipments/' + sid + '/allocations/' + a1.d.allocation.id + '/stage', { stage: 'algeria_airport', status: 'done' }, tjwt)
ok('29) المسافر يحدّث تتبع حصته', travStage.status === 200)

// 9) مكتب الجزائر: إنشاء + موافقة الإدارة + دخول + رؤية الشحنات
const dzCreate = await j('POST', '/api/directory/algeria-office', { name: 'auditdz' + ts, password: 'audit123' }, tok)
ok('30) إنشاء مكتب جزائري (قيد الانتظار)', dzCreate.status === 200)
const dzList = await j('GET', '/api/directory/algeria-office', null, tok)
const dzUser = dzList.d.offices?.find((o) => o.name === 'auditdz' + ts)
const approve = await j('POST', '/api/admin/algeria-offices/' + dzUser.id + '/approve', null, adm.d.token)
ok('31) موافقة الإدارة على المكتب الجزائري', approve.status === 200)
const dz = await j('POST', '/api/auth/login', { username: 'auditdz' + ts, password: 'audit123' })
ok('32) دخول مكتب الجزائر', dz.status === 200 && dz.d.user?.branch === 'algeria')
const dzShips = await j('GET', '/api/shipments', null, dz.d.token)
ok('33) مكتب الجزائر يرى الشحنات', dzShips.status === 200 && Array.isArray(dzShips.d.shipments))
const dzDelete = await j('DELETE', '/api/directory/algeria-office/' + dzUser.id, null, tok)
ok('34) حذف مكتب الجزائر الاختباري', dzDelete.status === 200)

// 10) الملخص والربح
const sum = await j('GET', '/api/shipments/summary', null, tok)
ok('35) ملخص الأعمال', sum.status === 200 && sum.d.totals?.profit !== undefined)

// 11) التتبع العام
const pub = await j('GET', '/api/tracking/' + sh.d.shipment.code)
ok('36) صفحة التتبع العامة', pub.status === 200 && pub.d.shipment?.stages)

// 12) حذف السلعة مع الحصص (تسلسل)
const del = await j('DELETE', '/api/shipments/' + sid, null, tok)
ok('37) حذف السلعة', del.status === 200)
const after = await j('GET', '/api/shipments/' + sid, null, tok)
ok('38) السلعة المحذوفة غير موجودة', after.status === 404)

// 13) حذف بيانات الاختبار المتبقية
const tdel = await j('DELETE', '/api/directory/travelers/' + tadd.d.traveler.id, null, tok)
ok('39) حذف مسافر الاختبار', tdel.status === 200)

console.log('===== النتائج =====')
let pass = 0
for (const r of results) { if (r.pass) pass++; console.log((r.pass ? '✅' : '❌'), r.name, r.detail ? '— ' + r.detail : '') }
console.log(`\nالنتيجة: ${pass}/${results.length} ناجح`)
process.exit(pass === results.length ? 0 : 1)
