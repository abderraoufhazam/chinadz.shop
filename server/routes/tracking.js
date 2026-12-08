import { Router } from 'express'
import { db } from '../db.js'
import { stagesOf } from './shipments.js'

const router = Router()

router.get('/:code', (req, res) => {
  const s = db.prepare('SELECT * FROM shipments WHERE code=?').get(String(req.params.code).toUpperCase())
  if (!s) return res.status(404).json({ error: 'رقم الشحنة غير موجود' })
  res.json({
    shipment: {
      code: s.code,
      stages: stagesOf(s.id)
    }
  })
})

export default router
