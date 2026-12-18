import { db } from './db.js'

// النطاق الجذري (قابل للتغيير عبر متغير البيئة ROOT_DOMAIN)
export const ROOT_DOMAIN = String(process.env.ROOT_DOMAIN || 'chinadz.shop').trim().toLowerCase().replace(/^\.+|\.+$/g, '')

// أسماء محجوزة لا يمكن منحها لمكتب (بنية تحتية + أسماء المنصة)
export const RESERVED_SUBDOMAINS = Object.freeze([
  'www', 'api', 'admin', 'platform', 'mail', 'ftp', 'smtp', 'imap', 'pop', 'webmail',
  'ns1', 'ns2', 'dns', 'cdn', 'app', 'status', 'help', 'support', 'docs', 'blog',
  'shop', 'chinadz', 'localhost'
])
const RESERVED_SET = new Set(RESERVED_SUBDOMAINS)
const SLUG_RE = /^[a-z0-9][a-z0-9-]*[a-z0-9]$/

// التحقق من صلاحية اسم النطاق الفرعي — يعيد رسالة خطأ عربية أو '' إن كان صالحًا
export function slugProblem(slug) {
  const s = String(slug || '')
  if (!s) return 'أدخل اسم النطاق الفرعي'
  if (s.length < 2 || s.length > 32) return 'اسم النطاق الفرعي يجب أن يكون بين حرفين و32 حرفًا'
  if (!SLUG_RE.test(s)) return 'اسم النطاق الفرعي يقبل الحروف الإنجليزية الصغيرة (a-z) والأرقام والشرطة (-) فقط، ويبدأ وينتهي بحرف أو رقم'
  if (s.includes('--')) return 'لا يمكن استخدام شرطتين متتاليتين في اسم النطاق الفرعي'
  if (s.startsWith('xn--')) return 'هذا الاسم غير مسموح'
  if (RESERVED_SET.has(s)) return 'هذا الاسم محجوز — اختر اسمًا آخر'
  return ''
}

// تطبيع مدخلات مدير المنصة (يقبل الاسم فقط أو النطاق الكامل)
export function normalizeSubdomainInput(raw) {
  let s = String(raw || '').trim().toLowerCase()
  s = s.replace(/^https?:\/\//, '').replace(/^\/+/, '').replace(/\/.*$/, '')
  if (s === ROOT_DOMAIN || s === 'www.' + ROOT_DOMAIN) return 'www'
  if (s.endsWith('.' + ROOT_DOMAIN)) s = s.slice(0, -(ROOT_DOMAIN.length + 1))
  if (s.endsWith('.')) s = s.slice(0, -1)
  return s
}

// قراءة اسم المضيف من ترويسة Host فقط (لا نثق بأي ترويسة يرسلها المتصفح لتحديد المكتب)
// - www.chinadz.shop / chinadz.shop / localhost / *.vercel.app  => الموقع الرئيسي
// - <slug>.chinadz.shop  => نطاق فرعي لمكتب
// - <a.b>.chinadz.shop   => نطاق فرعي غير معروف (غير مسجل)
export function hostInfo(req) {
  let h = String(req.headers.host || '').trim().toLowerCase()
  if (h.startsWith('[')) {
    h = '' // عنوان IPv6 حرفي — الموقع الرئيسي
  } else {
    h = h.replace(/:\d+$/, '')
  }
  h = h.replace(/\.$/, '')
  if (!h) return { kind: 'main', slug: null }
  if (h === ROOT_DOMAIN || h === 'www.' + ROOT_DOMAIN) return { kind: 'main', slug: null }
  if (h.endsWith('.' + ROOT_DOMAIN)) {
    const prefix = h.slice(0, -(ROOT_DOMAIN.length + 1))
    if (!prefix || prefix === 'www') return { kind: 'main', slug: null }
    if (prefix.includes('.')) return { kind: 'unknown', slug: prefix }
    return { kind: 'subdomain', slug: prefix }
  }
  // localhost / 127.0.0.1 / معاينات Vercel / أي مضيف آخر غير نطاقنا => الموقع الرئيسي
  return { kind: 'main', slug: null }
}

// وسيط: يحدد سياق النطاق الفرعي من Host ويجلب المكتب المرتبط به (إن وُجد)
export async function attachOfficeHost(req, res, next) {
  const hi = hostInfo(req)
  req.officeHost = { kind: hi.kind, slug: hi.slug || null, office: null }
  if (hi.kind === 'subdomain') {
    try {
      const o = await db.prepare('SELECT id, name, status, subdomain FROM offices WHERE subdomain=?').get(hi.slug)
      if (o) req.officeHost.office = o
    } catch {}
  }
  next()
}

// اقتراح تلقائي لاسم النطاق الفرعي اعتمادًا على اسم المكتب (قابل للتعديل من مدير المنصة)
export async function suggestSubdomain(name, officeId) {
  const latin = String(name || '').match(/[A-Za-z0-9]+/g) || []
  let base = latin.join('-').toLowerCase().replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '')
  const hasLetters = /[a-z]{2,}/.test(base)
  if (!hasLetters || base.length < 2) base = 'office-' + String(officeId || '').replace(/-/g, '').slice(0, 6)
  base = base.slice(0, 24).replace(/-+$/g, '')
  for (let i = 0; i < 100; i++) {
    let s = i === 0 ? base : `${base}-${i + 1}`
    s = s.slice(0, 32).replace(/-+$/g, '')
    if (slugProblem(s)) continue
    try {
      const ex = await db.prepare('SELECT id FROM offices WHERE subdomain=?').get(s)
      if (!ex) return s
    } catch { return s }
  }
  return 'office-' + String(officeId || '').replace(/-/g, '').slice(0, 6)
}

// فحص حيّ: هل النطاق الفرعي يعمل فعليًا عبر HTTPS ويشير إلى هذا المكتب؟
// يُستخدم في لوحة مدير المنصة لحالة النطاق (فعال / غير مهيأ)
export async function probeSubdomain(slug) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 6000)
  try {
    const r = await fetch(`https://${slug}.${ROOT_DOMAIN}/api/public/office`, {
      signal: ctrl.signal,
      headers: { 'x-subdomain-probe': '1' }
    })
    const j = await r.json().catch(() => null)
    return { ok: !!(r.ok && j && j.subdomain === slug && j.office), http: r.status }
  } catch {
    return { ok: false, http: null }
  } finally {
    clearTimeout(timer)
  }
}
