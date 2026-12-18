import { Router } from 'express'
import { db } from '../db.js'
import { PUBLIC_OFFICE_COLS, publicOffice } from '../office-public.js'

const router = Router()

// هوية المكتب العامّة المرتبطة بالنطاق الفرعي الحالي (من Host فقط)
// الموقع الرئيسي => office: null (لا كشف لأي مكتب)
router.get('/office', async (req, res) => {
  const oh = req.officeHost || {}
  if (oh.kind === 'main') return res.json({ office: null })
  if (!oh.office) return res.status(404).json({ error: 'هذا النطاق الفرعي غير مسجل', subdomain: oh.slug || null })
  try {
    const o = await db.prepare(`SELECT ${PUBLIC_OFFICE_COLS} FROM offices WHERE id=?`).get(oh.office.id)
    if (!o) return res.status(404).json({ error: 'هذا النطاق الفرعي غير مسجل' })
    res.set('Cache-Control', 'no-store')
    res.json({ subdomain: oh.slug, office: publicOffice(o) })
  } catch {
    res.status(500).json({ error: 'تعذر تحميل بيانات المكتب — حاول لاحقًا' })
  }
})

export default router
