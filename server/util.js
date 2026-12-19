import crypto from 'node:crypto'
import bcrypt from 'bcryptjs'

export const uid = () => crypto.randomUUID()

export function makeCode(prefix = 'CD') {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let s = ''
  for (let i = 0; i < 8; i++) s += chars[crypto.randomInt(chars.length)]
  return prefix + '-' + s
}

export function makeSerialCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const group = () => Array.from({ length: 4 }, () => chars[crypto.randomInt(chars.length)]).join('')
  return `${group()}-${group()}-${group()}`
}

export function makeClientCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
  const digits = '23456789'
  return letters[crypto.randomInt(letters.length)] + letters[crypto.randomInt(letters.length)] + digits[crypto.randomInt(digits.length)] + digits[crypto.randomInt(digits.length)]
}

export const hashPassword = (pw) => bcrypt.hash(pw, 10)
export const verifyPassword = (pw, hash) => {
  if (!hash) return Promise.resolve(false)
  return bcrypt.compare(pw, hash).catch(() => false)
}

export const now = () => new Date().toISOString()

export const STATUSES = {
  received_china: 'مستلمة في مكتب الصين',
  ready: 'جاهزة للتوصيل',
  assigned: 'أُسندت لمسافر',
  at_china_airport: 'مطار الصين',
  in_flight: 'في الرحلة',
  at_algeria_airport: 'مطار الجزائر',
  customs: 'الجمارك',
  en_route_office: 'في الطريق إلى المكتب',
  arrived_office: 'وصلت مكتب الجزائر',
  delivered: 'سُلّمت للزبون',
  seized: 'محجوزة جمركيًا',
  damaged: 'تالفة',
  lost: 'مفقودة'
}

export const STATUS_ORDER = [
  'received_china', 'ready', 'assigned', 'at_china_airport', 'in_flight',
  'at_algeria_airport', 'customs', 'en_route_office', 'arrived_office', 'delivered'
]

export const statusLabel = (s) => STATUSES[s] || s

export const SIMPLE_STATUSES = {
  received_china: 'مستلمة في الصين',
  assigned: 'أُسندت لمسافر',
  in_transit: 'في الطريق',
  arrived: 'وصلت مكتب الجزائر',
  delivered: 'سُلّمت للزبون',
  seized: 'محجوزة',
  damaged: 'تالفة',
  lost: 'مفقودة'
}

export const simpleStatusLabel = (s) => SIMPLE_STATUSES[s] || s

export const STAGE_ORDER = ['china_office', 'china_airport', 'algeria_airport', 'customs', 'to_office', 'arrived_office']

export const STAGE_LABELS = {
  china_office: 'المكتب في الصين',
  china_airport: 'المطار في الصين',
  algeria_airport: 'المطار في الجزائر',
  customs: 'تم اجتياز الجمارك',
  to_office: 'من المطار إلى المكتب الجزائري',
  arrived_office: 'وصلت مكتب الجزائر'
}

export const AIRPORT_DIFFICULTIES = {
  very_easy: 'سهل جدًا',
  easy: 'سهل',
  medium: 'متوسط',
  somewhat_hard: 'صعيب نوعًا ما',
  hard: 'صعب'
}

export const PART_ROLES = {
  traveler: 'المسافر',
  client: 'الزبون',
  manager: 'مدير المكتب',
  staff: 'موظف المكتب',
  admin: 'إدارة المنصة'
}

// تخزين الصور: الافتراضي دلو عام (photos) يرجع رابطًا عامًا؛
// مع { private: true } يرفع لدلو خاص (private) ويرجع المفتاح فقط
export async function saveImage(dataUrl, opts = {}) {
  if (!dataUrl || typeof dataUrl !== 'string') return null
  if (dataUrl.startsWith('http')) return dataUrl
  const m = dataUrl.match(/^data:(image\/(png|jpeg|jpg|webp|gif));base64,(.+)$/)
  if (!m) return dataUrl
  const buf = Buffer.from(m[3], 'base64')
  if (buf.length > 8 * 1024 * 1024) throw new Error('حجم الصورة كبير جدًا (الحد 8 ميغا)')
  const supabaseUrl = process.env.SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_KEY
  const isPrivate = !!opts.private
  const bucket = isPrivate ? 'private' : 'photos'
  if (supabaseUrl && serviceKey) {
    const ext = m[2] === 'jpeg' ? 'jpg' : m[2]
    const prefix = opts.prefix ? String(opts.prefix).replace(/^\/+|\/+$/g, '') + '/' : ''
    const name = `${prefix}${crypto.randomUUID()}.${ext}`
    try {
      const r = await fetch(`${supabaseUrl}/storage/v1/object/${bucket}/${name}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${serviceKey}`, 'Content-Type': m[1] },
        body: buf
      })
      if (r.ok) return isPrivate ? name : `${supabaseUrl}/storage/v1/object/public/photos/${name}`
    } catch {}
  }
  return dataUrl
}

// حذف ملف من التخزين الخاص (private) — محاولتان لتجاوز أخطاء الشبكة العابرة (يُستخدم لتنظيف الصور اليتيمة)
export async function deletePrivateObject(key) {
  if (!key || typeof key !== 'string') return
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

export const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100
