// خدمة التوقيع الإلكتروني وإثبات الاستلام — ChinaDz
// العمليات الثلاث فقط: مكتب الصين ← المسافر، المسافر ← مكتب الجزائر، مكتب الجزائر ← الزبون.
// التوقيع المرسوم على الشاشة = إثبات استلام إلكتروني داخل النظام (وليس توقيعًا رقميًا موثقًا بشهادة إلكترونية).
import crypto from 'node:crypto'
import qrcode from 'qrcode-generator'
import { db, withTx, audit } from './db.js'
import { saveImage, makeCode, round2, uid, STAGE_ORDER } from './util.js'

export const OPERATIONS = ['china_to_traveler', 'traveler_to_algeria', 'algeria_to_customer']
export const OP_LABELS = {
  china_to_traveler: 'تسليم مكتب الصين إلى المسافر',
  traveler_to_algeria: 'استلام مكتب الجزائر من المسافر',
  algeria_to_customer: 'تسليم مكتب الجزائر إلى الزبون'
}
export const OP_SHORT = {
  china_to_traveler: 'استلام المسافر من مكتب الصين',
  traveler_to_algeria: 'استلام مكتب الجزائر من المسافر',
  algeria_to_customer: 'استلام الزبون من مكتب الجزائر'
}
export const METHOD_LABELS = { device: 'توقيع على هاتف الموظف', qr: 'توقيع عبر QR Code' }
const TTL_SECONDS = Math.max(1, Number(process.env.SIGN_TTL_SECONDS || 900))
const SIG_MAX_BYTES = 600 * 1024
const PHONE_RE = /^\+?[0-9][0-9\s-]{4,22}$/

const clean = (v) => String(v == null ? '' : v).trim()

const httpErr = (status, msg) => { const e = new Error(msg); e.httpStatus = status; e.userMessage = msg; return e }

export const isOfficeRole = (u) => !!u && (u.role === 'manager' || u.role === 'staff')
export const isChinaRole = (u) => isOfficeRole(u) && u.branch !== 'algeria'
// استلام مكتب الجزائر والتسليم النهائي: موظفو مكتب الجزائر (branch=algeria) أو مدير المكتب
export const canAlgeriaHandoff = (u) => isOfficeRole(u) && (u.branch === 'algeria' || u.role === 'manager')

export function canPerformOperation(user, shipment, operation) {
  if (!user || !shipment || !isOfficeRole(user)) return false
  // موظف/مدير معطّل أو بانتظار الموافقة لا ينفّذ عمليات (مهم لطلبات QR التي أُنشئت قبل تعطيل الحساب)
  if (user.status && user.status !== 'active') return false
  if (shipment.office_id !== user.office_id) return false
  if (operation === 'china_to_traveler') return isChinaRole(user)
  if (operation === 'traveler_to_algeria' || operation === 'algeria_to_customer') return canAlgeriaHandoff(user)
  return false
}

function employeeRoleLabel(u) {
  if (!u) return ''
  if (u.role === 'manager') return 'مدير المكتب'
  return u.branch === 'algeria' ? 'موظف مكتب الجزائر' : 'موظف مكتب الصين'
}

const appUrl = () => String(process.env.APP_URL || 'https://www.chinadz.shop').replace(/\/+$/, '')

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex')
}

function makeQrDataUrl(text) {
  try {
    const qr = qrcode(0, 'M')
    qr.addData(text)
    qr.make()
    return qr.createDataURL(8, 4)
  } catch { return null }
}

// ===== التحقق من صورة التوقيع وحفظها في التخزين الخاص =====
export function validateSignature(dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl) return { error: 'التوقيع مطلوب — يرجى التوقيع أولًا' }
  const m = dataUrl.match(/^data:(image\/(png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/)
  if (!m) return { error: 'صيغة التوقيع غير صالحة' }
  const buf = Buffer.from(m[3], 'base64')
  if (!buf.length) return { error: 'التوقيع فارغ' }
  if (buf.length > SIG_MAX_BYTES) return { error: 'حجم التوقيع كبير جدًا — أعد المحاولة' }
  const ascii = (a, b) => buf.subarray(a, b).toString('ascii')
  const isPng = buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
  const isJpg = buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
  const isGif = buf.length > 6 && /^GIF8[79]a$/.test(ascii(0, 6))
  const isWebp = buf.length > 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP'
  const mime = m[1] === 'image/jpg' ? 'image/jpeg' : m[1]
  const ok = (mime === 'image/png' && isPng) || (mime === 'image/jpeg' && isJpg) || (mime === 'image/gif' && isGif) || (mime === 'image/webp' && isWebp)
  if (!ok) return { error: 'الملف ليس صورة توقيع صالحة' }
  return { ok: true, dataUrl, buf, mime, ext: m[2] === 'jpeg' ? 'jpg' : m[2] }
}

async function storeSignature(dataUrl, officeId) {
  const v = validateSignature(dataUrl)
  if (!v.ok) return { error: v.error }
  const key = await saveImage(v.dataUrl, { private: true, prefix: `signatures/${officeId}` })
  if (!key || String(key).startsWith('data:') || String(key).startsWith('http')) return { error: 'تعذر حفظ التوقيع — حاول مجددًا' }
  return { key, sha256: crypto.createHash('sha256').update(v.buf).digest('hex') }
}

async function deleteSignature(key) {
  await deletePrivateObject(key)
}

// حذف ملف من التخزين الخاص (توقيع أو أي ملف خاص) — محاولتان لتجاوز أخطاء الشبكة العابرة
export async function deletePrivateObject(key) {
  if (!key) return
  const base = process.env.SUPABASE_URL
  const svc = process.env.SUPABASE_SERVICE_KEY
  if (!base || !svc) return
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(`${base}/storage/v1/object/private/${key}`, { method: 'DELETE', headers: { Authorization: `Bearer ${svc}` } })
      if (r.ok || r.status === 404) return
    } catch {}
    await new Promise((res) => setTimeout(res, 300))
  }
}

export async function loadSignatureDataUrl(key) {
  try {
    const base = process.env.SUPABASE_URL
    const svc = process.env.SUPABASE_SERVICE_KEY
    if (!key || !base || !svc) return null
    const r = await fetch(`${base}/storage/v1/object/private/${key}`, { headers: { Authorization: `Bearer ${svc}` } })
    if (!r.ok) return null
    const buf = Buffer.from(await r.arrayBuffer())
    const ext = String(key).split('.').pop().toLowerCase()
    const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }[ext] || 'image/png'
    return `data:${mime};base64,${buf.toString('base64')}`
  } catch { return null }
}

// ===== صلاحية العملية حسب حالة الشحنة والإثباتات الحالية =====
export function operationAllowedByStatus(s, operation, evRows = []) {
  if (operation === 'china_to_traveler') {
    if (s.status === 'delivered') return 'الشحنة مسلّمة بالفعل'
    if (['arrived', 'seized', 'damaged', 'lost'].includes(s.status)) return 'حالة الشحنة لا تسمح بتسليمها للمسافر'
    if (evRows.some((e) => e.operation === 'china_to_traveler' && !e.allocation_id)) return 'تم تسجيل إثبات استلام المسافر مسبقًا'
    return ''
  }
  if (operation === 'traveler_to_algeria') {
    if (evRows.some((e) => e.operation === 'traveler_to_algeria' && !e.allocation_id)) return 'تم تسجيل إثبات استلام مكتب الجزائر مسبقًا'
    if (!['assigned', 'in_transit', 'arrived'].includes(s.status)) return 'حالة الشحنة لا تسمح باستلامها في مكتب الجزائر'
    return ''
  }
  if (operation === 'algeria_to_customer') {
    if (evRows.some((e) => e.operation === 'algeria_to_customer' && !e.allocation_id)) return 'تم تسجيل إثبات استلام الزبون مسبقًا'
    if (s.status !== 'arrived') return 'يجب استلام الشحنة في مكتب الجزائر أولًا قبل تسليمها للزبون'
    return ''
  }
  return 'عملية غير معروفة'
}

// ===== بناء بيانات الموقّع (موحّد للتوقيع المباشر و QR) =====
function buildSigner(operation, s, body, fallbackName) {
  const b = body || {}
  const name0 = clean(b.signer_name).slice(0, 120)
  const phone = clean(b.signer_phone).slice(0, 25) || null
  if (phone && !PHONE_RE.test(phone)) return { error: 'رقم الهاتف غير صحيح' }
  if (operation === 'algeria_to_customer') {
    const type = b.signer_type === 'representative' ? 'representative' : 'customer'
    if (type === 'representative') {
      const rel = clean(b.signer_role).slice(0, 80)
      if (name0.length < 2) return { error: 'أدخل اسم الشخص الذي استلم الشحنة' }
      if (rel.length < 2) return { error: 'أدخل صفة المستلم (مثال: الأخ، الابن، الموظف)' }
      return { signer: { name: name0, role: rel, type, onBehalfOf: s.client_name || null, phone } }
    }
    const nm = name0.length >= 2 ? name0 : clean(s.client_name)
    if (nm.length < 2) return { error: 'أدخل اسم المستلم' }
    return { signer: { name: nm, role: 'الزبون', type: 'customer', onBehalfOf: null, phone } }
  }
  const nm = name0.length >= 2 ? name0 : clean(fallbackName)
  if (nm.length < 2) return { error: 'أدخل اسم الموقّع' }
  return { signer: { name: nm, role: 'المسافر', type: 'traveler', onBehalfOf: null, phone } }
}

// ===== التحقق من بيانات العملية (خارج المعاملة) =====
async function validateOpPayload(s, operation, payload, evRows) {
  const p = payload || {}
  if (operation === 'china_to_traveler') {
    const kind = p.kind
    if (!['direct', 'manual', 'allocation'].includes(kind)) return { error: 'بيانات عملية التسليم غير مكتملة' }
    if (kind === 'allocation') {
      if (!['received_china', 'assigned', 'in_transit'].includes(s.status)) return { error: 'حالة الشحنة لا تسمح بإضافة حصص جديدة' }
      const t = await db.prepare('SELECT * FROM travelers WHERE id=? AND office_id=?').get(p.traveler_id, s.office_id)
      if (!t) return { error: 'اختر مسافرًا من القائمة' }
      const pieces = Number(p.pieces) || 0
      if (pieces <= 0) return { error: 'أدخل عدد القطع' }
      const total = Number(s.pieces) || 0
      const allocated = Number((await db.prepare('SELECT COALESCE(SUM(pieces),0) AS s FROM allocations WHERE shipment_id=?').get(s.id))?.s) || 0
      if (pieces > total - allocated) return { error: `المتبقي فقط ${Math.max(0, total - allocated)} قطعة` }
      const rate = Number(p.rate) || 0
      if (rate < 0) return { error: 'السعر لا يمكن أن يكون سالبًا' }
      if (p.algeria_office_user_id) {
        const dest = await db.prepare("SELECT id FROM users WHERE id=? AND office_id=? AND branch='algeria'").get(p.algeria_office_user_id, s.office_id)
        if (!dest) return { error: 'اختر مكتب الجزائر المستلم' }
      }
      return { ok: true, traveler: t }
    }
    if (kind === 'direct') {
      const stErr = operationAllowedByStatus(s, operation, evRows)
      if (stErr) return { error: stErr }
      if (!['received_china', 'assigned'].includes(s.status)) return { error: 'حالة الشحنة لا تسمح بتسليمها للمسافر' }
      const t = await db.prepare('SELECT * FROM travelers WHERE id=? AND office_id=?').get(p.traveler_id, s.office_id)
      if (!t) return { error: 'اختر مسافرًا من القائمة' }
      if (p.algeria_office_user_id) {
        const dest = await db.prepare("SELECT id FROM users WHERE id=? AND office_id=? AND branch='algeria'").get(p.algeria_office_user_id, s.office_id)
        if (!dest) return { error: 'اختر مكتب الجزائر المستلم' }
      }
      if ((Number(p.traveler_rate) || 0) < 0) return { error: 'السعر لا يمكن أن يكون سالبًا' }
      return { ok: true, traveler: t }
    }
    // manual
    const stErr = operationAllowedByStatus(s, operation, evRows)
    if (stErr) return { error: stErr }
    if (!['received_china', 'assigned'].includes(s.status)) return { error: 'حالة الشحنة لا تسمح بتسليمها للمسافر' }
    if (clean(p.traveler_name).length < 2) return { error: 'أدخل اسم ولقب المسافر' }
    if ((Number(p.traveler_rate) || 0) < 0) return { error: 'السعر لا يمكن أن يكون سالبًا' }
    return { ok: true }
  }
  const stErr = operationAllowedByStatus(s, operation, evRows)
  if (stErr) return { error: stErr }
  return { ok: true }
}

// ===== تنفيذ العملية + حفظ الإثبات في معاملة واحدة =====
export async function executeHandoff({ staff, shipment, operation, payload = {}, body = {}, method = 'device', requestId = null }) {
  if (!OPERATIONS.includes(operation)) return { status: 400, error: 'عملية غير صحيحة' }
  if (!canPerformOperation(staff, shipment, operation)) return { status: 403, error: 'لا تملك صلاحية تنفيذ هذه العملية' }

  // 1) حفظ التوقيع أولًا (خارج المعاملة) — إن فشل لا يتغير شيء
  const sig = await storeSignature(body.signature, shipment.office_id)
  if (sig.error) return { status: 400, error: sig.error }

  try {
    // 2) بيانات الموقّع (مع اسم افتراضي من سجل الشحنة عند الحاجة)
    let fallbackName = ''
    if (operation === 'china_to_traveler') {
      if (payload.kind === 'manual') fallbackName = payload.traveler_name || ''
      else if (payload.traveler_id) fallbackName = (await db.prepare('SELECT name FROM travelers WHERE id=? AND office_id=?').get(payload.traveler_id, shipment.office_id))?.name || ''
    } else if (operation === 'traveler_to_algeria') {
      fallbackName = shipment.traveler_name || (await db.prepare('SELECT traveler_name FROM allocations WHERE shipment_id=? ORDER BY created_at ASC LIMIT 1').get(shipment.id))?.traveler_name || ''
    }
    const built = buildSigner(operation, shipment, body, fallbackName)
    if (built.error) { await deleteSignature(sig.key); return { status: 400, error: built.error } }
    const signer = built.signer

    // 3) تنفيذ العملية + الإثبات ذريًا
    const result = await withTx(async (tx) => {
      const s = (await tx.q('SELECT * FROM shipments WHERE id=? AND office_id=?', [shipment.id, shipment.office_id])).rows[0]
      if (!s) throw httpErr(404, 'الشحنة غير موجودة')
      const evRows = (await tx.q('SELECT id, operation, allocation_id FROM evidence WHERE shipment_id=?', [s.id])).rows

      // حجز طلب QR (مرة واحدة فقط) — منع إعادة الاستخدام والتزامن
      if (requestId) {
        const claimed = (await tx.q("UPDATE signature_requests SET used_at=now(), status='used' WHERE id=? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > now() RETURNING *", [requestId])).rows[0]
        if (!claimed) throw httpErr(409, 'انتهت صلاحية رابط التوقيع أو تم استخدامه مسبقًا')
        if (claimed.shipment_id !== s.id) throw httpErr(409, 'رابط التوقيع لا يطابق الشحنة')
        if (claimed.operation !== operation) throw httpErr(409, 'رابط التوقيع لا يطابق العملية')
      }

      // تحقق من الحالة والإثباتات الحالية
      const stErr = operationAllowedByStatus(s, operation, evRows)
      if (stErr) throw httpErr(409, stErr)

      let allocationId = null
      let allocationCode = null
      let travelerCodeOut = null

      if (operation === 'china_to_traveler') {
        if (payload.kind === 'allocation') {
          const t = (await tx.q('SELECT * FROM travelers WHERE id=? AND office_id=?', [payload.traveler_id, s.office_id])).rows[0]
          if (!t) throw httpErr(400, 'اختر مسافرًا من القائمة')
          const p = Number(payload.pieces) || 0
          if (p <= 0) throw httpErr(400, 'أدخل عدد القطع')
          const total = Number(s.pieces) || 0
          const allocRows = (await tx.q('SELECT COALESCE(SUM(pieces),0) AS s FROM allocations WHERE shipment_id=?', [s.id])).rows[0]
          const allocated = Number(allocRows?.s) || 0
          if (p > total - allocated) throw httpErr(400, `المتبقي فقط ${Math.max(0, total - allocated)} قطعة`)
          const mode = payload.mode === 'per_kg' ? 'per_kg' : 'per_piece'
          const rate = Number(payload.rate) || 0
          if (rate < 0) throw httpErr(400, 'السعر لا يمكن أن يكون سالبًا')
          const wpp = Number(s.weight_per_piece) || 0
          const wkg = round2(p * wpp)
          const amount = round2(mode === 'per_kg' ? wkg * rate : p * rate)
          let destId = null
          if (payload.algeria_office_user_id) {
            const dest = (await tx.q("SELECT * FROM users WHERE id=? AND office_id=? AND branch='algeria'", [payload.algeria_office_user_id, s.office_id])).rows[0]
            if (!dest) throw httpErr(400, 'اختر مكتب الجزائر المستلم')
            destId = dest.id
          }
          allocationId = uid()
          allocationCode = makeCode('TR')
          await tx.q('INSERT INTO allocations (id, code, shipment_id, office_id, traveler_id, traveler_user_id, traveler_name, traveler_phone_china, traveler_phone_algeria, traveler_passport, traveler_wilaya, traveler_commune, traveler_neighborhood, pieces, weight_per_piece, weight_kg, mode, rate, total, status, algeria_office_user_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
            [allocationId, allocationCode, s.id, s.office_id, t.id, t.traveler_user_id || null, t.name, t.phone_china, t.phone_algeria, t.passport, t.wilaya, t.commune, t.neighborhood, p, wpp, wkg, mode, rate, amount, 'assigned', destId])
          for (const stage of STAGE_ORDER) {
            await tx.q('INSERT INTO allocation_stages (allocation_id, stage, status) VALUES (?,?,?) ON CONFLICT (allocation_id, stage) DO NOTHING', [allocationId, stage, 'pending'])
          }
          // اشتقاق حالة الشحنة (بدون إكمال «تم التسليم» — ذلك يتطلب إثبات الزبون)
          await deriveStatusTx(tx, s.id)
          if (t.traveler_user_id) {
            await tx.q('INSERT INTO notifications (id, office_id, user_id, type, title, body) VALUES (?,?,?,?,?,?)',
              [uid(), s.office_id, t.traveler_user_id, 'assignment', 'تم تخصيص شحنة لك', `تم تخصيص الشحنة ${s.code} لك من مكتب الصين.`])
          }
        } else if (payload.kind === 'manual') {
          const mode = payload.traveler_mode === 'per_piece' ? 'per_piece' : 'per_kg'
          const rate = Number(payload.traveler_rate) || 0
          let total = 0
          if (mode === 'per_kg' && s.weight_kg) total = s.weight_kg * rate
          else if (mode === 'per_piece' && s.pieces) total = s.pieces * rate
          let passportPhoto = payload.traveler_passport_photo || null
          if (passportPhoto && String(passportPhoto).startsWith('data:')) passportPhoto = null
          travelerCodeOut = makeCode('TR')
          await tx.q(
            `UPDATE shipments SET traveler_name=?, traveler_phone_china=?, traveler_phone_algeria=?, traveler_passport=?, traveler_passport_photo=?, traveler_wilaya=?, traveler_commune=?, traveler_neighborhood=?, traveler_departure_date=?, traveler_mode=?, traveler_rate=?, traveler_total=?, traveler_code=?, status='assigned', updated_at=now() WHERE id=?`,
            [payload.traveler_name, payload.traveler_phone_china || null, payload.traveler_phone_algeria || null, payload.traveler_passport || null, passportPhoto, payload.traveler_wilaya || null, payload.traveler_commune || null, payload.traveler_neighborhood || null, payload.traveler_departure_date || null, mode, rate, round2(total), travelerCodeOut, s.id]
          )
        } else {
          // direct: اختيار مسافر من القائمة (نفس توصيل السلعة الحالي)
          const t = (await tx.q('SELECT * FROM travelers WHERE id=? AND office_id=?', [payload.traveler_id, s.office_id])).rows[0]
          if (!t) throw httpErr(400, 'اختر مسافرًا من القائمة')
          let destId = null
          if (payload.algeria_office_user_id) {
            const dest = (await tx.q("SELECT * FROM users WHERE id=? AND office_id=? AND branch='algeria'", [payload.algeria_office_user_id, s.office_id])).rows[0]
            if (!dest) throw httpErr(400, 'اختر مكتب الجزائر المستلم')
            destId = dest.id
          }
          const mode = payload.traveler_mode === 'per_piece' ? 'per_piece' : 'per_kg'
          const rate = Number(payload.traveler_rate) || 0
          if (rate < 0) throw httpErr(400, 'السعر لا يمكن أن يكون سالبًا')
          let total = 0
          if (mode === 'per_kg' && s.weight_kg) total = s.weight_kg * rate
          else if (mode === 'per_piece' && s.pieces) total = s.pieces * rate
          travelerCodeOut = makeCode('TR')
          await tx.q(
            `UPDATE shipments SET traveler_name=?, traveler_phone_china=?, traveler_phone_algeria=?, traveler_passport=?, traveler_passport_photo=?, traveler_wilaya=?, traveler_commune=?, traveler_neighborhood=?, traveler_mode=?, traveler_rate=?, traveler_total=?, traveler_code=?, traveler_user_id=?, algeria_office_user_id=?, status='assigned', updated_at=now() WHERE id=?`,
            [t.name, t.phone_china, t.phone_algeria, t.passport, t.passport_photo, t.wilaya, t.commune, t.neighborhood, mode, rate, round2(total), travelerCodeOut, t.traveler_user_id || null, destId, s.id]
          )
        }
      } else if (operation === 'traveler_to_algeria') {
        await tx.q("UPDATE shipments SET status='arrived', updated_at=now() WHERE id=?", [s.id])
        const existing = (await tx.q("SELECT * FROM tracking_stages WHERE shipment_id=? AND stage='arrived_office'", [s.id])).rows[0]
        const nowIso = new Date().toISOString()
        if (existing) await tx.q("UPDATE tracking_stages SET status='done', done_at=? WHERE shipment_id=? AND stage='arrived_office'", [nowIso, s.id])
        else await tx.q("INSERT INTO tracking_stages (shipment_id, stage, status, done_at) VALUES (?,?,?,?)", [s.id, 'arrived_office', 'done', nowIso])
      } else if (operation === 'algeria_to_customer') {
        await tx.q("UPDATE shipments SET status='delivered', paid_client=1, updated_at=now() WHERE id=?", [s.id])
        await tx.q('INSERT INTO payments (id, office_id, shipment_id, kind, direction, amount, party_name, recorded_by) VALUES (?,?,?,?,?,?,?,?)',
          [uid(), s.office_id, s.id, 'client_payment', 'in', s.client_total_final, s.client_name, staff.id])
      }

      // 4) حفظ الإثبات المستقل
      const evidenceId = uid()
      try {
        await tx.q(
          `INSERT INTO evidence (id, office_id, shipment_id, allocation_id, operation, signer_name, signer_role, signer_type, signer_phone, on_behalf_of, method, signature_key, signature_sha256, employee_user_id, employee_name, employee_role, signature_request_id, signed_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,now())`,
          [evidenceId, s.office_id, s.id, allocationId, operation, signer.name, signer.role, signer.type, signer.phone || null, signer.onBehalfOf || null, method === 'qr' ? 'qr' : 'device', sig.key, sig.sha256, staff.id, staff.name || null, employeeRoleLabel(staff), requestId || null]
        )
      } catch (e) {
        if (e && e.code === '23505') throw httpErr(409, 'تم تسجيل إثبات هذه العملية مسبقًا')
        throw e
      }
      if (requestId) await tx.q('UPDATE signature_requests SET used_evidence_id=? WHERE id=?', [evidenceId, requestId])

      return { evidenceId, allocationId, allocationCode, travelerCode: travelerCodeOut }
    })

    // 5) التدقيق بعد نجاح المعاملة
    const evDetails = { evidence_id: result.evidenceId, shipment_id: shipment.id, operation, method, signer_type: signer.type, allocation_id: result.allocationId || null }
    if (operation === 'china_to_traveler') {
      if (payload.kind === 'allocation') await audit(staff, 'allocation.create', 'shipment', shipment.id, { ...evDetails, code: result.allocationCode })
      else if (payload.kind === 'manual') await audit(staff, 'shipment.handover', 'shipment', shipment.id, { ...evDetails, traveler: payload.traveler_name })
      else await audit(staff, 'shipment.deliver_goods', 'shipment', shipment.id, { ...evDetails, traveler: payload.traveler_name || undefined })
    } else if (operation === 'traveler_to_algeria') {
      await audit(staff, 'shipment.confirm_arrival', 'shipment', shipment.id, evDetails)
    } else if (operation === 'algeria_to_customer') {
      await audit(staff, 'shipment.deliver', 'shipment', shipment.id, { ...evDetails, signer_role: signer.role, on_behalf_of: signer.onBehalfOf || null })
    }
    await audit(staff, 'evidence.create', 'evidence', result.evidenceId, evDetails)

    return { ok: true, evidenceId: result.evidenceId, operation, allocationId: result.allocationId, allocationCode: result.allocationCode }
  } catch (e) {
    await deleteSignature(sig.key)
    if (e && e.httpStatus) return { status: e.httpStatus, error: e.userMessage || 'تعذر تنفيذ العملية' }
    if (e && e.code === '23505') return { status: 409, error: 'تم تسجيل إثبات هذه العملية مسبقًا' }
    return { status: 500, error: 'تعذر حفظ التوقيع وإكمال العملية — حاول مجددًا' }
  }
}

// اشتقاق حالة الشحنة من الحصص — لا يُكمل «تم التسليم» أبدًا (يتطلب إثبات الزبون)
async function deriveStatusTx(tx, shipmentId) {
  const s = (await tx.q('SELECT * FROM shipments WHERE id=?', [shipmentId])).rows[0]
  if (!s) return
  // لا تُشتق الحالة بعد وصول الشحنة لمكتب الجزائر أو تسليمها أو تسجيل حالة استثنائية (تمنع ارتداد arrived → in_transit)
  if (['arrived', 'delivered', 'seized', 'damaged', 'lost'].includes(s.status)) return
  const allocs = (await tx.q('SELECT * FROM allocations WHERE shipment_id=?', [shipmentId])).rows
  if (!allocs.length) return
  const total = Number(s.pieces) || 0
  const allocated = allocs.reduce((x, a) => x + (Number(a.pieces) || 0), 0)
  const fully = total > 0 && allocated >= total
  let status
  if (allocs.some((a) => ['in_transit', 'arrived'].includes(a.status))) status = 'in_transit'
  else if (fully) status = 'assigned'
  else status = 'received_china'
  if (status !== s.status) await tx.q('UPDATE shipments SET status=?, updated_at=now() WHERE id=?', [status, shipmentId])
}

// ===== إنشاء طلب توقيع QR =====
export async function createSignatureRequest({ staff, shipment, operation, payload = {} }) {
  if (!OPERATIONS.includes(operation)) return { status: 400, error: 'عملية غير صحيحة' }
  if (!canPerformOperation(staff, shipment, operation)) return { status: 403, error: 'لا تملك صلاحية تنفيذ هذه العملية' }
  const evRows = await db.prepare('SELECT id, operation, allocation_id FROM evidence WHERE shipment_id=?').all(shipment.id)
  const p = payload || {}
  if (operation === 'china_to_traveler') {
    if (p.kind === 'manual' && p.traveler_passport_photo) { p.traveler_passport_photo = null }
    if (p.kind === 'allocation') {
      if (p.traveler_passport_photo) p.traveler_passport_photo = null
    }
    const v = await validateOpPayload(shipment, operation, p, evRows)
    if (v.error) return { status: 400, error: v.error }
  } else {
    const stErr = operationAllowedByStatus(shipment, operation, evRows)
    if (stErr) return { status: 400, error: stErr }
  }
  // إلغاء أي طلبات معلقة سابقة لنفس الشحنة والعملية
  await db.prepare("UPDATE signature_requests SET cancelled_at=now(), status='cancelled' WHERE shipment_id=? AND operation=? AND used_at IS NULL AND cancelled_at IS NULL").run(shipment.id, operation)

  let prefillName = null
  let typeHint = 'traveler'
  if (operation === 'china_to_traveler') {
    if (p.kind === 'manual') prefillName = clean(p.traveler_name) || null
    else if (p.traveler_id) prefillName = (await db.prepare('SELECT name FROM travelers WHERE id=? AND office_id=?').get(p.traveler_id, shipment.office_id))?.name || null
  } else if (operation === 'traveler_to_algeria') {
    prefillName = shipment.traveler_name || (await db.prepare('SELECT traveler_name FROM allocations WHERE shipment_id=? ORDER BY created_at ASC LIMIT 1').get(shipment.id))?.traveler_name || null
  } else {
    typeHint = 'customer'
  }

  const id = uid()
  const token = crypto.randomBytes(32).toString('base64url')
  const tokenHash = hashToken(token)
  const expiresAt = new Date(Date.now() + TTL_SECONDS * 1000).toISOString()
  await db.prepare(
    'INSERT INTO signature_requests (id, token_hash, office_id, shipment_id, operation, payload, signer_prefill_name, signer_type_hint, created_by, created_by_name, expires_at, status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)'
  ).run(id, tokenHash, shipment.office_id, shipment.id, operation, JSON.stringify(p || {}), prefillName, typeHint, staff.id, staff.name || null, expiresAt, 'pending')
  const url = `${appUrl()}/sign/${token}`
  const qr = makeQrDataUrl(url)
  await audit(staff, 'signature.request', 'shipment', shipment.id, { operation, request_id: id, method: 'qr' })
  return {
    ok: true,
    request: {
      id,
      url,
      qr_data_url: qr,
      expires_at: expiresAt,
      ttl_seconds: TTL_SECONDS,
      operation,
      operation_label: OP_LABELS[operation],
      shipment_code: shipment.code || null
    }
  }
}

export async function getSignatureRequestStatus(user, id) {
  const r = await db.prepare('SELECT * FROM signature_requests WHERE id=?').get(id)
  if (!r) return { status: 404, error: 'طلب التوقيع غير موجود' }
  if (!isOfficeRole(user) || r.office_id !== user.office_id) return { status: 404, error: 'طلب التوقيع غير موجود' }
  let st = r.status
  if (r.used_at) st = 'used'
  else if (r.cancelled_at) st = 'cancelled'
  else if (new Date(r.expires_at).getTime() <= Date.now()) {
    st = 'expired'
    if (r.status !== 'expired') await db.prepare("UPDATE signature_requests SET status='expired' WHERE id=?").run(r.id)
  }
  return { ok: true, id: r.id, status: st, expires_at: r.expires_at, evidence_id: r.used_evidence_id || null, operation: r.operation, operation_label: OP_LABELS[r.operation] }
}

export async function cancelSignatureRequest(user, id) {
  const r = await db.prepare('SELECT * FROM signature_requests WHERE id=?').get(id)
  if (!r) return { status: 404, error: 'طلب التوقيع غير موجود' }
  if (!isOfficeRole(user) || r.office_id !== user.office_id) return { status: 404, error: 'طلب التوقيع غير موجود' }
  if (r.used_at) return { status: 409, error: 'تم استخدام الرمز بالفعل' }
  if (!r.cancelled_at) {
    await db.prepare("UPDATE signature_requests SET cancelled_at=now(), status='cancelled' WHERE id=? AND used_at IS NULL").run(r.id)
    await audit(user, 'signature.cancel', 'shipment', r.shipment_id, { request_id: r.id, operation: r.operation })
  }
  return { ok: true, status: 'cancelled' }
}

// ===== التوقيع عبر رابط QR (عام — بدون حساب) =====
export async function getSignRequestInfo(token) {
  const r = await db.prepare('SELECT * FROM signature_requests WHERE token_hash=?').get(hashToken(token))
  if (!r) return { status: 404, error: 'رابط التوقيع غير صالح أو غير موجود' }
  if (r.used_at) return { status: 409, code: 'used', error: 'تم استخدام رابط التوقيع مسبقًا — لا يمكن إعادة استخدامه' }
  if (r.cancelled_at) return { status: 410, code: 'cancelled', error: 'تم إلغاء رابط التوقيع — اطلب من الموظف رمزًا جديدًا' }
  if (new Date(r.expires_at).getTime() <= Date.now()) {
    if (r.status !== 'expired') await db.prepare("UPDATE signature_requests SET status='expired' WHERE id=?").run(r.id)
    return { status: 410, code: 'expired', error: 'انتهت صلاحية رابط التوقيع — اطلب من الموظف رمزًا جديدًا' }
  }
  const s = await db.prepare('SELECT id, code FROM shipments WHERE id=?').get(r.shipment_id)
  if (!s) return { status: 404, error: 'الشحنة غير موجودة' }
  const o = await db.prepare('SELECT name, logo FROM offices WHERE id=?').get(r.office_id)
  const typeHint = r.operation === 'algeria_to_customer' ? 'customer' : 'traveler'
  return {
    status: 200,
    info: {
      status: 'pending',
      operation: r.operation,
      operation_label: OP_LABELS[r.operation],
      operation_short: OP_SHORT[r.operation],
      shipment_code: s.code,
      office: { name: o?.name || 'ChinaDz', logo: o?.logo || null },
      signer_type_hint: typeHint,
      signer_prefill_name: typeHint === 'traveler' ? (r.signer_prefill_name || null) : null,
      expires_at: r.expires_at
    }
  }
}

export async function signByToken(token, body = {}) {
  const r = await db.prepare('SELECT * FROM signature_requests WHERE token_hash=?').get(hashToken(token))
  if (!r) return { status: 404, error: 'رابط التوقيع غير صالح أو غير موجود' }
  if (r.used_at) return { status: 409, error: 'تم استخدام رابط التوقيع مسبقًا — لا يمكن إعادة استخدامه' }
  if (r.cancelled_at) return { status: 410, error: 'تم إلغاء رابط التوقيع — اطلب من الموظف رمزًا جديدًا' }
  if (new Date(r.expires_at).getTime() <= Date.now()) {
    if (r.status !== 'expired') await db.prepare("UPDATE signature_requests SET status='expired' WHERE id=?").run(r.id)
    return { status: 410, error: 'انتهت صلاحية رابط التوقيع — اطلب من الموظف رمزًا جديدًا' }
  }
  const s = await db.prepare('SELECT * FROM shipments WHERE id=?').get(r.shipment_id)
  if (!s) return { status: 404, error: 'الشحنة غير موجودة' }
  const staff = await db.prepare('SELECT * FROM users WHERE id=?').get(r.created_by)
  if (!staff || (staff.status && staff.status !== 'active')) return { status: 409, error: 'تعذر التحقق من الموظف المسؤول — اطلب من الموظف إنشاء رمز جديد' }
  const payload = r.payload && typeof r.payload === 'object' ? r.payload : {}
  const res = await executeHandoff({
    staff,
    shipment: s,
    operation: r.operation,
    payload,
    body: {
      signer_name: body.signer_name,
      signer_phone: body.signer_phone,
      signer_type: body.signer_type,
      signer_role: body.signer_role,
      signature: body.signature
    },
    method: 'qr',
    requestId: r.id
  })
  if (res.error) return { status: res.status || 400, error: res.error }
  return { ok: true, evidence_id: res.evidenceId, operation: r.operation, operation_label: OP_LABELS[r.operation] }
}

// ===== قراءة الإثبات (للموظفين المخولين والأدمن) =====
export async function getEvidenceDetail(user, id) {
  const ev = await db.prepare('SELECT * FROM evidence WHERE id=?').get(id)
  if (!ev) return { status: 404, error: 'الإثبات غير موجود' }
  if (user.role === 'admin') {
    // مسموح للقراءة فقط
  } else if (isOfficeRole(user)) {
    if (ev.office_id !== user.office_id) return { status: 404, error: 'الإثبات غير موجود' }
  } else {
    return { status: 403, error: 'لا تملك صلاحية عرض الإثبات' }
  }
  const s = await db.prepare('SELECT code, description FROM shipments WHERE id=?').get(ev.shipment_id)
  const alloc = ev.allocation_id ? await db.prepare('SELECT code, traveler_name FROM allocations WHERE id=?').get(ev.allocation_id) : null
  const o = await db.prepare('SELECT name, logo, phone, brand_primary, brand_secondary, brand_address FROM offices WHERE id=?').get(ev.office_id)
  const sig = await loadSignatureDataUrl(ev.signature_key)
  return {
    status: 200,
    evidence: {
      id: ev.id,
      operation: ev.operation,
      operation_label: OP_LABELS[ev.operation] || ev.operation,
      operation_short: OP_SHORT[ev.operation] || ev.operation,
      shipment_id: ev.shipment_id,
      shipment_code: s?.code || null,
      shipment_description: s?.description || null,
      allocation_id: ev.allocation_id || null,
      allocation_code: alloc?.code || null,
      allocation_traveler_name: alloc?.traveler_name || null,
      signer_name: ev.signer_name,
      signer_role: ev.signer_role || '',
      signer_type: ev.signer_type,
      signer_phone: ev.signer_phone || null,
      on_behalf_of: ev.on_behalf_of || null,
      method: ev.method,
      method_label: METHOD_LABELS[ev.method] || ev.method,
      signed_at: ev.signed_at,
      employee: { id: ev.employee_user_id || null, name: ev.employee_name || '', role: ev.employee_role || '' },
      office: {
        name: o?.name || 'ChinaDz',
        logo: o?.logo || null,
        primary: o?.brand_primary || null,
        secondary: o?.brand_secondary || null,
        phone: o?.phone || null,
        address: o?.brand_address || null
      },
      signature_data_url: sig,
      voided_at: ev.voided_at || null,
      void_reason: ev.void_reason || null,
      voided_by_name: ev.voided_by_name || null
    }
  }
}

// ===== إلغاء/تصحيح استثنائي بواسطة مدير المنصة فقط =====
export async function voidEvidence(adminUser, id, reason) {
  const r = clean(reason).slice(0, 300)
  if (r.length < 5) return { status: 400, error: 'اذكر سبب التصحيح (5 أحرف على الأقل)' }
  const ev = await db.prepare('SELECT * FROM evidence WHERE id=?').get(id)
  if (!ev) return { status: 404, error: 'الإثبات غير موجود' }
  if (ev.voided_at) return { status: 409, error: 'الإثبات ملغى/مصحح مسبقًا' }
  // تحديث ذري: يمنع إلغاءين متزامنين من الكتابة فوق سبب/مسؤول الإلغاء الأول
  const upd = await db.prepare('UPDATE evidence SET voided_at=now(), void_reason=?, voided_by=?, voided_by_name=? WHERE id=? AND voided_at IS NULL').run(r, adminUser.id, adminUser.name || null, ev.id)
  if (!upd.changes) return { status: 409, error: 'الإثبات ملغى/مصحح مسبقًا' }
  await audit(adminUser, 'evidence.void', 'evidence', ev.id, { reason: r, shipment_id: ev.shipment_id, operation: ev.operation, signer_name: ev.signer_name })
  return { ok: true, evidence_id: ev.id, voided_at: new Date().toISOString() }
}

// ===== ملخصات الإثباتات لقائمة تفاصيل الشحنة (بدون صورة التوقيع) =====
export async function evidenceSummariesFor(shipmentIds) {
  if (!shipmentIds || !shipmentIds.length) return []
  const rows = await db.prepare(
    'SELECT id, shipment_id, allocation_id, operation, signer_name, signer_role, signer_type, signer_phone, on_behalf_of, method, signed_at, employee_user_id, employee_name, employee_role, voided_at, void_reason FROM evidence WHERE shipment_id = ANY(?) ORDER BY signed_at ASC'
  ).all(shipmentIds)
  return rows.map((e) => ({
    id: e.id,
    shipment_id: e.shipment_id,
    allocation_id: e.allocation_id || null,
    operation: e.operation,
    operation_label: OP_LABELS[e.operation] || e.operation,
    operation_short: OP_SHORT[e.operation] || e.operation,
    signer_name: e.signer_name,
    signer_role: e.signer_role || '',
    signer_type: e.signer_type,
    signer_phone: e.signer_phone || null,
    on_behalf_of: e.on_behalf_of || null,
    method: e.method,
    method_label: METHOD_LABELS[e.method] || e.method,
    signed_at: e.signed_at,
    employee_name: e.employee_name || '',
    employee_role: e.employee_role || '',
    voided_at: e.voided_at || null,
    void_reason: e.void_reason || null
  }))
}
