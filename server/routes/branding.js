import { Router } from 'express'
import { db, audit } from '../db.js'
import { requireAuth, requireRole } from '../auth.js'
import { saveImage } from '../util.js'
import { canEditBranding, cleanupUnusedBrandFile } from '../branding-util.js'

const router = Router()
// صاحب المكتب/الدور المخوّل فقط (مدير/موظف) — لا مسافر ولا زبون
router.use(requireAuth, requireRole('manager', 'staff'))

const HEX = /^#[0-9a-fA-F]{6}$/
const PHONE = /^\+?[0-9][0-9\s-]{4,22}$/
const BRAND_COLS = 'id, name, logo, phone, brand_primary, brand_secondary, brand_cover, brand_whatsapp, brand_address, brand_welcome, brand_show_contact'

const shape = (o) => ({
  name: o.name || '',
  logo: o.logo || '',
  phone: o.phone || '',
  primary: o.brand_primary || '',
  secondary: o.brand_secondary || '',
  cover: o.brand_cover || '',
  whatsapp: o.brand_whatsapp || '',
  address: o.brand_address || '',
  welcome: o.brand_welcome || '',
  show_contact: !!o.brand_show_contact
})

// التحقق من صورة (نوع/حجم/بصمة الملف) — تمنع الملفات التنفيذية وغير الصور
function validateImage(dataUrl, maxBytes, label) {
  const s = String(dataUrl || '')
  const m = s.match(/^data:(image\/(png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/)
  if (!m) return { error: `صيغة الصورة غير مدعومة (${label}) — استخدم PNG أو JPG أو WebP أو GIF فقط` }
  const mime = m[1] === 'image/jpg' ? 'image/jpeg' : m[1]
  const buf = Buffer.from(m[3], 'base64')
  if (!buf.length) return { error: `الصورة فارغة (${label})` }
  if (buf.length > maxBytes) return { error: `حجم الصورة كبير جدًا (${label}) — الحد ${Math.round(maxBytes / 1024 / 1024)} م.ب` }
  const ascii = (a, b) => buf.subarray(a, b).toString('ascii')
  const isPng = buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
  const isJpg = buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
  const isGif = buf.length > 6 && /^GIF8[79]a$/.test(ascii(0, 6))
  const isWebp = buf.length > 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP'
  const ok = (mime === 'image/png' && isPng) || (mime === 'image/jpeg' && isJpg) || (mime === 'image/gif' && isGif) || (mime === 'image/webp' && isWebp)
  if (!ok) return { error: `الملف ليس صورة صالحة (${label})` }
  return { ok: true }
}

// قراءة إعدادات الهوية للمكتب الحالي (حسب office_id من الجلسة فقط)
router.get('/', async (req, res) => {
  const o = await db.prepare(`SELECT ${BRAND_COLS} FROM offices WHERE id=?`).get(req.user.office_id)
  if (!o) return res.status(404).json({ error: 'المكتب غير موجود' })
  res.json({ branding: shape(o) })
})

// حفظ إعدادات الهوية — office_id يُقرأ من الجلسة فقط (لا يُقبل من الطلب)
// الصلاحية: مدير المكتب الصيني فقط (الخادم يفرضها؛ القراءة متاحة لموظفي المكتب)
router.put('/', async (req, res) => {
  try {
    if (!canEditBranding(req.user)) return res.status(403).json({ error: 'تعديل الهوية التجارية متاح لمدير المكتب الصيني فقط' })
    const o = await db.prepare(`SELECT ${BRAND_COLS} FROM offices WHERE id=?`).get(req.user.office_id)
    if (!o) return res.status(404).json({ error: 'المكتب غير موجود' })
    const b = req.body || {}

    // الاسم التجاري
    let name = o.name || ''
    if (b.name !== undefined) {
      const n = String(b.name).trim()
      if (!n) return res.status(400).json({ error: 'اسم المكتب التجاري مطلوب' })
      if (n.length > 80) return res.status(400).json({ error: 'اسم المكتب طويل جدًا (الحد 80 حرفًا)' })
      if (n !== o.name) {
        const ex = await db.prepare('SELECT id FROM offices WHERE name=?').get(n)
        if (ex && ex.id !== o.id) return res.status(409).json({ error: 'هذا الاسم مستخدم من مكتب آخر' })
      }
      name = n
    }

    // الألوان (hex فقط) — الفراغ يعني إلغاء اللون (الافتراضي)
    const parseColor = (v, cur) => {
      if (v === undefined) return { ok: true, val: cur || null }
      const c = String(v ?? '').trim()
      if (!c) return { ok: true, val: null }
      if (!HEX.test(c)) return { ok: false, error: 'صيغة اللون غير صحيحة (مثال: #2563eb)' }
      return { ok: true, val: c.toLowerCase() }
    }
    const primary = parseColor(b.primary, o.brand_primary)
    if (!primary.ok) return res.status(400).json({ error: primary.error })
    const secondary = parseColor(b.secondary, o.brand_secondary)
    if (!secondary.ok) return res.status(400).json({ error: secondary.error })

    // النصوص
    const text = (v, cur, max, label) => {
      if (v === undefined) return { ok: true, val: cur || null }
      const s = String(v ?? '').trim()
      if (s.length > max) return { ok: false, error: `${label} طويل جدًا (الحد ${max} حرفًا)` }
      return { ok: true, val: s || null }
    }
    const phone = text(b.phone, o.phone, 25, 'رقم الهاتف')
    if (!phone.ok) return res.status(400).json({ error: phone.error })
    if (phone.val && !PHONE.test(phone.val)) return res.status(400).json({ error: 'رقم الهاتف غير صحيح' })
    const whatsapp = text(b.whatsapp, o.brand_whatsapp, 25, 'رقم WhatsApp')
    if (!whatsapp.ok) return res.status(400).json({ error: whatsapp.error })
    if (whatsapp.val && !PHONE.test(whatsapp.val)) return res.status(400).json({ error: 'رقم WhatsApp غير صحيح' })
    const address = text(b.address, o.brand_address, 200, 'عنوان المكتب')
    if (!address.ok) return res.status(400).json({ error: address.error })
    const welcome = text(b.welcome, o.brand_welcome, 300, 'الرسالة الترحيبية')
    if (!welcome.ok) return res.status(400).json({ error: welcome.error })

    let showContact = !!o.brand_show_contact
    if (b.show_contact !== undefined) showContact = !!b.show_contact
    if (showContact && !phone.val && !whatsapp.val && !address.val) {
      return res.status(400).json({ error: 'أضف رقم هاتف أو WhatsApp أو عنوانًا أولًا، أو ألغِ خيار إظهار معلومات التواصل' })
    }

    // الشعار: يُرفع أولًا ولا تُحدَّث القاعدة إلا بعد نجاح الرفع (لا يُحذف القديم عند الفشل)
    let logo = o.logo
    if (b.logo !== undefined) {
      if (b.logo === null || b.logo === '') {
        logo = null // إزالة الشعار — يُحذف الملف القديم بعد نجاح الحفظ فقط
      } else if (String(b.logo) !== o.logo) {
        const v = String(b.logo)
        if (!v.startsWith('data:')) return res.status(400).json({ error: 'صورة الشعار غير صالحة — أعد رفع الصورة' })
        const chk = validateImage(v, 2 * 1024 * 1024, 'الشعار')
        if (chk.error) return res.status(400).json({ error: chk.error })
        const saved = await saveImage(v, { prefix: `branding/${o.id}` })
        if (!saved || String(saved).startsWith('data:')) return res.status(500).json({ error: 'تعذر رفع الشعار — حاول مجددًا' })
        logo = saved
      }
    }

    // صورة الغلاف (اختيارية) — null/'' يعني إزالتها
    let cover = o.brand_cover
    if (b.cover !== undefined) {
      if (b.cover === null || b.cover === '') cover = null
      else if (String(b.cover) !== o.brand_cover) {
        const v = String(b.cover)
        if (!v.startsWith('data:')) return res.status(400).json({ error: 'صورة الغلاف غير صالحة — أعد رفع الصورة' })
        const chk = validateImage(v, 4 * 1024 * 1024, 'الغلاف')
        if (chk.error) return res.status(400).json({ error: chk.error })
        const saved = await saveImage(v, { prefix: `branding/${o.id}` })
        if (!saved || String(saved).startsWith('data:')) return res.status(500).json({ error: 'تعذر رفع الغلاف — حاول مجددًا' })
        cover = saved
      }
    }

    await db.prepare(
      'UPDATE offices SET name=?, logo=?, phone=?, brand_primary=?, brand_secondary=?, brand_cover=?, brand_whatsapp=?, brand_address=?, brand_welcome=?, brand_show_contact=? WHERE id=?'
    ).run(name, logo, phone.val, primary.val, secondary.val, cover, whatsapp.val, address.val, welcome.val, showContact, o.id)
    await audit(req.user, 'office.branding', 'office', o.id)

    // تنظيف الصور القديمة بعد نجاح الحفظ فقط (الشعار/الغلاف المستبدل أو المُزال)
    if (o.logo && o.logo !== logo) await cleanupUnusedBrandFile(o.logo)
    if (o.brand_cover && o.brand_cover !== cover) await cleanupUnusedBrandFile(o.brand_cover)

    const fresh = await db.prepare(`SELECT ${BRAND_COLS} FROM offices WHERE id=?`).get(o.id)
    res.json({ branding: shape(fresh) })
  } catch (e) {
    res.status(500).json({ error: 'تعذر حفظ الهوية التجارية — حاول لاحقًا' })
  }
})

export default router
