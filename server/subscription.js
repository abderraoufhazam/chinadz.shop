import { db } from './db.js'

// المكتب الصيني فقط هو المعني بالاشتراكات
export const isChinaOffice = (u) => (u.role === 'manager' || u.role === 'staff') && u.branch !== 'algeria'

// أحدث اشتراك نشط (أقصى تاريخ انتهاء — لأن التجديد المبكر يكدّس المدد بلا تداخل)
export async function latestSubscription(officeId) {
  if (!officeId) return null
  return db.prepare("SELECT * FROM subscriptions WHERE office_id=? AND status='active' ORDER BY end_date DESC LIMIT 1").get(officeId)
}

// حالة الاشتراك: none / active / expired
export async function subscriptionStatus(officeId) {
  const s = await latestSubscription(officeId)
  if (!s) return { status: 'none', subscription: null }
  const end = new Date(s.end_date).getTime()
  const daysLeft = (end - Date.now()) / 86400000
  if (end <= Date.now()) return { status: 'expired', subscription: s }
  return { status: 'active', subscription: s, days_left: Math.ceil(daysLeft) }
}

// وسيط: يمنع المكتب الصيني من العمل بدون اشتراك نشط (يُطبق على الخادم وليس الواجهة فقط)
export async function requireActiveSubscription(req, res, next) {
  if (!isChinaOffice(req.user)) return next()
  const st = await subscriptionStatus(req.user.office_id)
  req.subscriptionStatus = st
  if (st.status === 'active') return next()
  const err = st.status === 'expired'
    ? 'انتهى اشتراك مكتبكم — يرجى تجديد الاشتراك'
    : 'لا يوجد اشتراك نشط لمكتبكم'
  return res.status(403).json({ error: err, subscription_expired: true, status: st.status })
}

// إضافة أشهر إلى تاريخ
export function addMonths(isoDate, months) {
  const d = new Date(isoDate)
  d.setMonth(d.getMonth() + months)
  return d.toISOString()
}

export const PLAN_LABELS = { 3: '3 أشهر', 6: '6 أشهر', 12: 'سنة كاملة' }
export const PAYMENT_METHODS = ['alipay', 'baridimob', 'cash']
export const PAYMENT_LABELS = { alipay: 'Alipay', baridimob: 'BaridiMob (بريدي موب)', cash: 'نقدًا يدًا بيد' }
