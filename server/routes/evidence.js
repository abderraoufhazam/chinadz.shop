import { Router } from 'express'
import { db } from '../db.js'
import { requireAuth } from '../auth.js'
import {
  isOfficeRole,
  createSignatureRequest,
  getSignatureRequestStatus,
  cancelSignatureRequest,
  getEvidenceDetail
} from '../evidence-service.js'

const router = Router()
router.use(requireAuth)

// إنشاء طلب توقيع عبر QR (موظف مكتب مخوّل فقط)
router.post('/requests', async (req, res) => {
  try {
    if (!isOfficeRole(req.user)) return res.status(403).json({ error: 'خاص بموظفي المكتب المخوّلين' })
    const b = req.body || {}
    const shipmentId = b.shipment_id
    if (!shipmentId) return res.status(400).json({ error: 'الشحنة مطلوبة' })
    const payload = b.payload && typeof b.payload === 'object' ? b.payload : {}
    const s = await db.prepare('SELECT * FROM shipments WHERE id=? AND office_id=?').get(shipmentId, req.user.office_id)
    if (!s) return res.status(404).json({ error: 'الشحنة غير موجودة' })
    const r = await createSignatureRequest({ staff: req.user, shipment: s, operation: b.operation, payload })
    if (r.error) return res.status(r.status || 400).json({ error: r.error })
    res.json(r)
  } catch {
    res.status(500).json({ error: 'تعذر إنشاء رمز التوقيع — حاول لاحقًا' })
  }
})

// حالة طلب QR (للموظف الذي أنشأه — نفس المكتب)
router.get('/requests/:id', async (req, res) => {
  try {
    if (!isOfficeRole(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
    const r = await getSignatureRequestStatus(req.user, req.params.id)
    if (r.error) return res.status(r.status || 400).json({ error: r.error })
    res.json(r)
  } catch {
    res.status(500).json({ error: 'تعذر جلب حالة الطلب' })
  }
})

// إلغاء رمز QR قبل استخدامه
router.post('/requests/:id/cancel', async (req, res) => {
  try {
    if (!isOfficeRole(req.user)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
    const r = await cancelSignatureRequest(req.user, req.params.id)
    if (r.error) return res.status(r.status || 400).json({ error: r.error })
    res.json(r)
  } catch {
    res.status(500).json({ error: 'تعذر إلغاء الرمز' })
  }
})

// تفاصيل إثبات (مع صورة التوقيع) — لموظفي نفس المكتب أو الأدمن فقط
router.get('/:id', async (req, res) => {
  try {
    const r = await getEvidenceDetail(req.user, req.params.id)
    if (r.error) return res.status(r.status || 400).json({ error: r.error })
    res.set('Cache-Control', 'no-store')
    res.json({ evidence: r.evidence })
  } catch {
    res.status(500).json({ error: 'تعذر جلب الإثبات' })
  }
})

export default router
