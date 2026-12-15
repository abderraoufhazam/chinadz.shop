import { Router } from 'express'
import { db } from '../db.js'
import { uid } from '../util.js'

const router = Router()

// يعمل يوميًا عبر Vercel Cron: يولّد إشعارات قبل الانتهاء (7/3/1 يوم) وعند الانتهاء
router.get('/notifications', async (req, res) => {
  const subs = await db.prepare("SELECT * FROM subscriptions WHERE status='active'").all()
  // أحدث اشتراك لكل مكتب (أقصى نهاية)
  const latest = {}
  for (const s of subs) {
    if (!latest[s.office_id] || new Date(s.end_date) > new Date(latest[s.office_id].end_date)) latest[s.office_id] = s
  }
  let created = 0
  for (const officeId of Object.keys(latest)) {
    const s = latest[officeId]
    const daysLeft = Math.ceil((new Date(s.end_date).getTime() - Date.now()) / 86400000)
    let type = null, title = '', body = ''
    const endStr = new Date(s.end_date).toISOString().slice(0, 10)
    if (daysLeft <= 0) {
      type = 'expired'; title = 'انتهى اشتراككم'
      body = `انتهت مدة اشتراككم في ChinaDz (${endStr}). للاستمرار في العمل، يرجى التواصل مع الإدارة لتجديد الاشتراك.`
    } else if (daysLeft === 1) {
      type = 'expiry_1d'; title = 'اشتراككم ينتهي غدًا'
      body = `ينتهي اشتراككم غدًا (${endStr}). يرجى تجديد الاشتراك قبل انتهائه لتفادي توقف العمل.`
    } else if (daysLeft <= 3) {
      type = 'expiry_3d'; title = 'بقي 3 أيام على انتهاء الاشتراك'
      body = `ينتهي اشتراككم بتاريخ ${endStr}. يرجى التواصل مع الإدارة للتجديد.`
    } else if (daysLeft <= 7) {
      type = 'expiry_7d'; title = 'اقترب انتهاء الاشتراك'
      body = `ينتهي اشتراككم بتاريخ ${endStr} (خلال 7 أيام). يرجى الترتيب للتجديد.`
    }
    if (!type) continue
    // منع التكرار لنفس الاشتراك والنوع
    const dup = await db.prepare('SELECT * FROM notifications WHERE office_id=? AND type=? AND subscription_id=?').get(officeId, type, s.id)
    if (dup) continue
    await db.prepare('INSERT INTO notifications (id, office_id, type, title, body, subscription_id) VALUES (?,?,?,?,?,?)')
      .run(uid(), officeId, type, title, body, s.id)
    created++
  }
  res.json({ ok: true, created })
})

export default router
