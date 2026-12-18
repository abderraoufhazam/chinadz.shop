import { Router } from 'express'
import { db } from '../db.js'
import { STAGE_LABELS, STAGE_ORDER } from '../util.js'
import { PUBLIC_OFFICE_COLS, publicOffice } from '../office-public.js'

const router = Router()

// التتبع العام: بكود الشحنة فقط — لا كود مسافر ولا بيانات شخصية/مالية/داخلية
const CODE_RE = /^CD-[A-Z0-9]{8}$/

// تسميات وحالات عامة (للزبون) مشتقة من حالة الشحنة
const PUBLIC_STATUS = {
  received_china: { label: 'استلمنا شحنتك في مكتب الصين', tone: 'blue' },
  ready: { label: 'شحنتك جاهزة للشحن', tone: 'blue' },
  assigned: { label: 'شحنتك أُسندت إلى مسافر', tone: 'amber' },
  at_china_airport: { label: 'شحنتك في مطار الصين', tone: 'amber' },
  in_flight: { label: 'شحنتك في الطريق إلى الجزائر', tone: 'amber' },
  at_algeria_airport: { label: 'شحنتك وصلت إلى مطار الجزائر', tone: 'amber' },
  customs: { label: 'شحنتك قيد الإجراءات الجمركية', tone: 'amber' },
  en_route_office: { label: 'شحنتك في الطريق إلى مكتب الجزائر', tone: 'amber' },
  arrived_office: { label: 'وصلت شحنتك إلى مكتب الجزائر', tone: 'blue' },
  delivered: { label: 'تم تسليم شحنتك بنجاح', tone: 'green' },
  seized: { label: 'شحنتك محجوزة جمركيًا — يرجى التواصل مع المكتب', tone: 'red' },
  damaged: { label: 'شحنتك تعرضت لأضرار — يرجى التواصل مع المكتب', tone: 'red' },
  lost: { label: 'شحنتك مفقودة — يرجى التواصل مع المكتب', tone: 'red' }
}

// حد بسيط لمعدل الطلبات (في الذاكرة) لمنع إساءة استخدام البحث بالكود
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

router.get('/:code', async (req, res) => {
  try {
    const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim()
    if (tooMany(ip)) return res.status(429).json({ error: 'محاولات كثيرة — يرجى المحاولة بعد دقيقة' })

    const code = String(req.params.code || '').trim().toUpperCase()
    if (!CODE_RE.test(code)) {
      return res.status(400).json({ error: 'صيغة الكود غير صحيحة — الكود يبدأ بـ CD- ويتكون من 8 خانات، مثال: CD-AB12CD34' })
    }

    // على النطاق الفرعي: المكتب يُحدَّد من Host فقط، والبحث محصور في شحنات ذلك المكتب
    // (لا يُقبل office_id من المتصفح، ولا يمكن الوصول لشحنة مكتب آخر)
    const oh = req.officeHost || {}
    if (oh.kind !== 'main' && !oh.office) {
      return res.status(404).json({ error: 'هذا النطاق الفرعي غير مسجل' })
    }
    const scopedOffice = oh.kind === 'subdomain' ? oh.office : null
    const s = scopedOffice
      ? await db.prepare(
          'SELECT id, code, description, pieces, weight_kg, status, traveler_departure_date, expected_arrival, created_at, office_id FROM shipments WHERE code=? AND office_id=?'
        ).get(code, scopedOffice.id)
      : await db.prepare(
          'SELECT id, code, description, pieces, weight_kg, status, traveler_departure_date, expected_arrival, created_at, office_id FROM shipments WHERE code=?'
        ).get(code)
    if (!s) {
      return res.status(404).json({
        error: scopedOffice
          ? 'لم نعثر على شحنة بهذا الكود في هذا المكتب — تأكد من الكود وحاول مرة أخرى'
          : 'لم نعثر على شحنة بهذا الكود — تأكد من الكود وحاول مرة أخرى'
      })
    }

    const rows = await db.prepare('SELECT stage, status, photo, done_at FROM tracking_stages WHERE shipment_id=?').all(s.id)
    const map = Object.fromEntries(rows.map((r) => [r.stage, r]))

    const delivered = s.status === 'delivered'
    const arrivedStage = map.arrived_office?.status === 'done'
    const arrived_algeria = arrivedStage || s.status === 'arrived_office' || delivered

    // الحالات: مكتملة / حالية / قادمة (بالتسلسل) — بلا حقل الصعوبة الداخلي
    let currentSet = false
    const stages = STAGE_ORDER.map((stage) => {
      const r = map[stage]
      const done = r?.status === 'done'
      let state = done ? 'done' : 'upcoming'
      if (!done && !delivered && !currentSet) { state = 'current'; currentSet = true }
      return {
        stage,
        label: STAGE_LABELS[stage] || stage,
        state,
        done_at: done ? (r?.done_at || null) : null,
        photo: done && r?.photo ? r.photo : null
      }
    })

    const lastUpdate = stages.map((x) => x.done_at).filter(Boolean).sort().slice(-1)[0] || null
    const meta = PUBLIC_STATUS[s.status] || { label: 'شحنتك قيد التتبع', tone: 'blue' }
    const o = await db.prepare(`SELECT ${PUBLIC_OFFICE_COLS} FROM offices WHERE id=?`).get(s.office_id)
    // هوية عامة فقط: الاسم/الشعار/الألوان/الترحيب، ومعلومات التواصل فقط إن فعّلها المكتب
    const office = publicOffice(o)

    // منع تخزين النتائج مؤقتًا (الكود جزء من الرابط)
    res.set('Cache-Control', 'no-store')
    res.json({
      shipment: {
        code: s.code,
        description: s.description || null,
        pieces: s.pieces ?? null,
        weight_kg: s.weight_kg ?? null,
        status_label: meta.label,
        status_tone: meta.tone,
        delivered,
        arrived_algeria,
        departure_date: s.traveler_departure_date || null,
        expected_arrival: s.expected_arrival || null,
        last_update_at: lastUpdate,
        created_at: s.created_at,
        stages,
        office
      }
    })
  } catch (e) {
    res.status(500).json({ error: 'تعذر جلب بيانات الشحنة — حاول لاحقًا' })
  }
})

export default router
