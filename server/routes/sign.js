import { Router } from 'express'
import { getSignRequestInfo, signByToken } from '../evidence-service.js'

const router = Router()

// حد بسيط لمعدل الطلبات على صفحات التوقيع العامة (60/دقيقة لكل IP)
const hits = new Map()
function tooMany(ip) {
  const now = Date.now()
  const win = 60 * 1000
  let e = hits.get(ip)
  if (!e || now > e.reset) { e = { count: 0, reset: now + win }; hits.set(ip, e) }
  e.count += 1
  if (hits.size > 5000) { for (const [k, v] of hits) if (now > v.reset) hits.delete(k) }
  return e.count > 60
}
const clientIp = (req) => String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim()

// معلومات صفحة التوقيع العامة (بيانات محدودة جدًا — بلا أي معلومات حساسة)
router.get('/:token', async (req, res) => {
  try {
    if (tooMany(clientIp(req))) return res.status(429).json({ error: 'محاولات كثيرة — يرجى المحاولة بعد دقيقة' })
    const r = await getSignRequestInfo(String(req.params.token || ''))
    if (r.error) return res.status(r.status || 400).json({ error: r.error, code: r.code || null })
    res.set('Cache-Control', 'no-store')
    res.json(r.info)
  } catch {
    res.status(500).json({ error: 'تعذر تحميل رابط التوقيع — حاول لاحقًا' })
  }
})

// إرسال التوقيع (عام — بلا حساب) — ينفّذ العملية ويحفظ الإثبات مرة واحدة فقط
router.post('/:token', async (req, res) => {
  try {
    if (tooMany(clientIp(req))) return res.status(429).json({ error: 'محاولات كثيرة — يرجى المحاولة بعد دقيقة' })
    const r = await signByToken(String(req.params.token || ''), req.body || {})
    if (r.error) return res.status(r.status || 400).json({ error: r.error, code: r.code || null })
    res.set('Cache-Control', 'no-store')
    res.json(r)
  } catch {
    res.status(500).json({ error: 'تعذر حفظ التوقيع — حاول مجددًا' })
  }
})

export default router
