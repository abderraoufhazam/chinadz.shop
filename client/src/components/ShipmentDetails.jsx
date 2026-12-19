import { useState } from 'react'
import api from '../api'
import { Badge, Modal, fmt, fmtDate, statusColor, imgSrc } from './ui'
import { usePrices } from '../PriceContext'
import StageTracker from './StageTracker'
import Invoice from './Invoice'
import EvidenceModal from './EvidenceModal'

const EVIDENCE_ROWS = [
  { operation: 'china_to_traveler', title: 'استلام المسافر من مكتب الصين', pending: 'بانتظار توقيع المسافر', icon: '📦' },
  { operation: 'traveler_to_algeria', title: 'استلام مكتب الجزائر من المسافر', pending: 'بانتظار الاستلام في مكتب الجزائر', icon: '🛬' },
  { operation: 'algeria_to_customer', title: 'استلام الزبون من مكتب الجزائر', pending: 'بانتظار التسليم', icon: '🏠' }
]
const METHOD_LABEL = { device: 'هاتف الموظف', qr: 'QR Code' }
const fmtShort = (iso) => {
  try { return new Date(iso).toLocaleString('ar-DZ', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) } catch { return '' }
}

function Row({ k, v, ltr, strong }) {
  return (
    <div className="detail-row">
      <span className="k">{k}</span>
      <span className={strong ? 'strong' : ''} dir={ltr ? 'ltr' : undefined}>{v || v === 0 ? v : '—'}</span>
    </div>
  )
}

function RateTraveler({ s }) {
  const [stars, setStars] = useState(0)
  const [comment, setComment] = useState('')
  const [done, setDone] = useState(false)
  const [err, setErr] = useState('')
  const submit = () => {
    if (stars < 1) return setErr('اختر عدد النجوم')
    api.post('/traveler/rate', { shipment_id: s.id, traveler_user_id: s.traveler_user_id, stars, comment })
      .then(() => setDone(true)).catch((e) => setErr(e.response?.data?.error || 'خطأ'))
  }
  if (done) return <div className="small" style={{ color: 'var(--green, #16a34a)' }}>تم تقييم المسافر ✓</div>
  return (
    <div className="rate-box">
      <div className="small muted">تقييم المسافر:</div>
      <div className="stars-pick" dir="ltr">
        {[1, 2, 3, 4, 5].map((n) => <button key={n} className={`star-btn ${n <= stars ? 'on' : ''}`} onClick={() => setStars(n)}>★</button>)}
      </div>
      <input className="input" placeholder="تعليق (اختياري)" value={comment} onChange={(e) => setComment(e.target.value)} />
      {err && <div className="small" style={{ color: 'var(--red, #dc2626)' }}>{err}</div>}
      <button className="btn sm primary" onClick={submit}>إرسال التقييم</button>
    </div>
  )
}

export default function ShipmentDetails({ shipment: s, onClose, onTrack, onInvoice, onAllocStatus }) {
  const { showPrices } = usePrices()
  const [allocTrack, setAllocTrack] = useState(null)
  const [allocInvoice, setAllocInvoice] = useState(null)
  const [evidenceView, setEvidenceView] = useState(null)
  const money = (n) => (showPrices ? fmt(n) : '••••')
  const fees = Array.isArray(s.extra_fees) ? s.extra_fees : []
  const evList = Array.isArray(s.evidence) ? s.evidence : []
  const legacyMissing = (op) => {
    if (op === 'china_to_traveler') return ['assigned', 'in_transit', 'arrived', 'delivered'].includes(s.status)
    if (op === 'traveler_to_algeria') return ['arrived', 'delivered'].includes(s.status)
    if (op === 'algeria_to_customer') return s.status === 'delivered'
    return false
  }
  return (
    <Modal title={`تفاصيل السلعة — ${s.code}`} onClose={onClose} wide>
      <div className="between mb">
        <Badge color={statusColor(s.status)}>{s.status_label}</Badge>
        <div className="small muted">تاريخ الإنشاء: {fmtDate(s.created_at)}</div>
      </div>

      <div className="grid grid-2">
        <div className="detail-box">
          <h3 className="detail-title">الزبون</h3>
          <Row k="الاسم" v={s.client_name} />
          <Row k="الهاتف" v={s.client_phone} ltr />
          <Row k="كود الزبون" v={s.client_code} ltr />
          <Row k="نوع التسعير" v={s.client_mode === 'per_piece' ? 'بالقطعة' : 'بالكيلوغرام'} />
          <Row k="سعر الوحدة" v={money(s.client_rate || 0)} />
          {s.original_rate ? <Row k="سعر القطعة الأصلي (تعويض)" v={money(s.original_rate)} /> : null}
          <Row k="الإجمالي" v={money(s.client_total || 0)} />
          {fees.length > 0 && <Row k="رسوم إضافية" v={showPrices ? fees.map((f) => `${f.label}: ${fmt(f.amount)}`).join(' • ') : '••••'} />}
          <Row k="الإجمالي النهائي" v={money(s.client_total_final || 0)} strong />
        </div>

        <div className="detail-box">
          <h3 className="detail-title">المسافر</h3>
          <Row k="الاسم" v={s.traveler_name} />
          {s.status === 'delivered' && s.traveler_user_id && <RateTraveler s={s} />}
          <Row k="هاتف الصين" v={s.traveler_phone_china} ltr />
          <Row k="هاتف الجزائر" v={s.traveler_phone_algeria} ltr />
          <Row k="الجواز" v={s.traveler_passport} ltr />
          <Row k="الولاية / البلدية" v={[s.traveler_wilaya, s.traveler_commune].filter(Boolean).join(' • ')} />
          <Row k="نوع التسعير" v={s.traveler_mode === 'per_piece' ? 'بالقطعة' : 'بالكيلوغرام'} />
          <Row k="سعر الوحدة" v={money(s.traveler_rate || 0)} />
          <Row k="الأجرة" v={money(s.traveler_total || 0)} strong />
        </div>
      </div>

      <div className="detail-box mt">
        <h3 className="detail-title">السلعة</h3>
        <div className="grid grid-2">
          <div>
            <Row k="الوصف" v={s.description} />
            <Row k="عدد القطع" v={s.pieces} />
            <Row k="وزن القطعة" v={s.weight_per_piece ? s.weight_per_piece + ' كلغ' : null} />
            <Row k="الوزن الإجمالي" v={s.weight_kg ? s.weight_kg + ' كلغ' : null} />
          </div>
          <div>
            <Row k="المسار" v={[s.city_china, s.city_algeria].filter(Boolean).join(' ← ')} />
            <Row k="الوصول المتوقع" v={s.expected_arrival} />
            <Row k="دفع المسافر" v={s.paid_traveler ? '✓ نعم' : 'لا'} />
            <Row k="دفع الزبون" v={s.paid_client ? '✓ نعم' : 'لا'} />
          </div>
        </div>
        {s.damaged_pieces > 0 && <Row k="القطع المتلفة" v={showPrices ? `${s.damaged_pieces} (تعويض ${fmt(s.damage_total)})` : '••••'} />}
      </div>

      {Array.isArray(s.allocations) && s.allocations.length > 0 && (
        <div className="detail-box mt">
          <h3 className="detail-title">المسافرون وحصصهم ({s.allocations.length})</h3>
          {s.allocations.map((a) => (
            <div key={a.id} className="alloc-row">
              <div>
                <b>{a.traveler_name}</b>
                {a.code && <span className="code-chip" dir="ltr" style={{ marginInlineStart: 6 }}>{a.code}</span>}
                <div className="small muted">{a.pieces} قطعة • {a.mode === 'per_kg' ? 'بالكلغ' : 'بالقطعة'} × {money(a.rate)} • سعر القطعة {money(a.piece_price)}</div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="money-strong">{money(a.total)}</span>
                <button className="btn sm" onClick={() => setAllocTrack(a)}>تتبع</button>
                {(a.status === 'arrived' || a.status === 'delivered') && <button className="btn sm" onClick={() => setAllocInvoice(a)}>🧾 فاتورة</button>}
                {onAllocStatus ? (
                  <select className="input alloc-status" value={a.status} onChange={(e) => onAllocStatus(a.id, e.target.value)}>
                    <option value="assigned">مُسندة</option>
                    <option value="in_transit">في الطريق</option>
                    <option value="arrived">وصلت</option>
                    <option value="delivered">مسلّمة</option>
                  </select>
                ) : <Badge color={statusColor(a.status)}>{a.status_label}</Badge>}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="detail-box mt ev-section">
        <h3 className="detail-title">سجل إثباتات الاستلام</h3>
        <div className="ev-list">
          {EVIDENCE_ROWS.map((row) => {
            const list = evList.filter((e) => e.operation === row.operation)
            const completed = list.length > 0
            const allVoided = completed && list.every((e) => e.voided_at)
            const legacy = !completed && legacyMissing(row.operation)
            return (
              <div key={row.operation} className={`ev-row ${completed ? (allVoided ? 'voided' : 'done') : 'pending'}`}>
                <div className="ev-row-head">
                  <div className="ev-row-title">
                    <span className="ev-ico">{row.icon}</span>
                    <span>{row.title}</span>
                    {completed && list.length > 1 && <span className="ev-count">{list.length} إثباتات</span>}
                  </div>
                  <span className={`ev-badge ${allVoided ? 'void' : completed ? 'ok' : legacy ? 'legacy' : 'wait'}`}>
                    {allVoided ? 'ملغى/مصحح' : completed ? 'مكتمل' : legacy ? 'لم يُسجَّل (عملية سابقة)' : row.pending}
                  </span>
                </div>
                {completed && (
                  <div className="ev-items">
                    {list.map((e) => (
                      <div key={e.id} className={`ev-item ${e.voided_at ? 'is-void' : ''}`}>
                        <div className="ev-item-main">
                          <div className="ev-signer">
                            <b>{e.signer_name}</b>
                            {e.signer_role ? <span className="muted small"> · {e.signer_role}</span> : null}
                            <span className="ev-method">{METHOD_LABEL[e.method] || e.method}</span>
                          </div>
                          <div className="small muted">
                            {fmtShort(e.signed_at)} · {e.employee_name || 'موظف المكتب'}{e.employee_role ? ` (${e.employee_role})` : ''}
                          </div>
                          {e.voided_at && <div className="small ev-void">ملغى/مصحح: {e.void_reason || 'بدون سبب'}</div>}
                        </div>
                        <button type="button" className="btn sm" onClick={() => setEvidenceView(e.id)}>👁 عرض / 🖨 PDF</button>
                      </div>
                    ))}
                  </div>
                )}
                {!completed && legacy && <div className="small muted ev-legacy-note">عملية تمت قبل تفعيل نظام التوقيع الإلكتروني — لا يوجد إثبات توقيع محفوظ لها.</div>}
              </div>
            )
          })}
        </div>
        <div className="small muted ev-hint">🔏 كل إثبات يُحفظ تلقائيًا عند إكمال العملية (توقيع على هاتف الموظف أو عبر QR) ولا يمكن تعديله أو حذفه من الواجهة.</div>
      </div>

      {Array.isArray(s.photos) && s.photos.length > 0 && (
        <div className="detail-box mt">
          <h3 className="detail-title">صور السلعة</h3>
          <div className="photos">{s.photos.map((p, i) => <img key={i} src={imgSrc(p)} alt="" />)}</div>
        </div>
      )}

      {allocTrack && <StageTracker shipment={s} allocation={allocTrack} readOnly onClose={() => setAllocTrack(null)} />}
      {allocInvoice && <Invoice shipment={s} allocation={allocInvoice} type="traveler" onClose={() => setAllocInvoice(null)} />}
      {evidenceView && <EvidenceModal evidenceId={evidenceView} onClose={() => setEvidenceView(null)} />}

      <div className="modal-actions">
        {onInvoice && <button className="btn" onClick={() => onInvoice('client')}>فاتورة الزبون</button>}
        {onInvoice && s.traveler_total > 0 && <button className="btn" onClick={() => onInvoice('traveler')}>فاتورة المسافر</button>}
        {onTrack && <button className="btn" onClick={onTrack}>تتبع</button>}
        <button className="btn primary" onClick={onClose}>إغلاق</button>
      </div>
    </Modal>
  )
}
