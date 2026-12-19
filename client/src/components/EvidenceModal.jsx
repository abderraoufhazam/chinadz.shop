import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import api from '../api'
import { Modal, imgSrc } from './ui'

function fmtFull(iso) {
  if (!iso) return '—'
  const d = new Date(iso)
  if (isNaN(d)) return '—'
  return d.toLocaleString('ar-DZ', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

// إثبات الاستلام: عرض كامل + طباعة/حفظ PDF (A4) بهوية المكتب
export default function EvidenceModal({ evidenceId, onClose }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    setLoading(true); setError('')
    api.get('/evidence/' + evidenceId)
      .then((r) => { if (alive) setData(r.data.evidence) })
      .catch((e) => { if (alive) setError(e.response?.data?.error || 'تعذر جلب الإثبات') })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [evidenceId])

  const e = data
  const grad = e ? `linear-gradient(135deg, ${e.office?.primary || '#1d4ed8'}, ${e.office?.secondary || '#60a5fa'})` : undefined

  return createPortal(
    <div className="evidence-print-portal">
      <Modal title={`إثبات استلام — ${e?.operation_short || ''}`} onClose={onClose} wide>
        {loading && <div className="muted" style={{ padding: '1.5rem', textAlign: 'center' }}>جاري تحميل الإثبات…</div>}
        {error && <div className="error-box">{error}</div>}
        {e && (
          <>
            <div className="proof-sheet">
              <div className="proof-head" style={{ background: grad }}>
                <div className="proof-brand">
                  {e.office?.logo ? <img className="proof-logo" src={imgSrc(e.office.logo)} alt="" /> : <span className="proof-logo-fallback">CD</span>}
                  <div>
                    <div className="proof-office-name">{e.office?.name || 'ChinaDz'}</div>
                    <div className="proof-office-sub">إثبات استلام شحنة — ChinaDz</div>
                  </div>
                </div>
                <div className="proof-tag">إثبات استلام</div>
              </div>

              {(e.office?.phone || e.office?.address) && (
                <div className="proof-contact">
                  {e.office?.phone && <span dir="ltr">📞 {e.office.phone}</span>}
                  {e.office?.address && <span>📍 {e.office.address}</span>}
                </div>
              )}

              {e.voided_at && (
                <div className="proof-void">
                  ⚠️ هذا الإثبات ملغى/مصحح إداريًا — السبب: {e.void_reason || '—'} · بواسطة: {e.voided_by_name || 'الإدارة'}
                </div>
              )}

              <div className="proof-title-row">
                <div>
                  <div className="proof-meta-label">نوع العملية</div>
                  <div className="proof-op">{e.operation_label}</div>
                </div>
                <div className="proof-id">
                  <div className="proof-meta-label">رقم الإثبات</div>
                  <div dir="ltr" className="proof-id-val">{String(e.id).slice(0, 8).toUpperCase()}</div>
                </div>
              </div>

              <div className="proof-grid">
                <div className="proof-box">
                  <div className="proof-box-title">بيانات الشحنة</div>
                  <div className="proof-row"><span>رقم الشحنة</span><b dir="ltr">{e.shipment_code || '—'}</b></div>
                  {e.allocation_code && <div className="proof-row"><span>حصة المسافر</span><b dir="ltr">{e.allocation_code}</b></div>}
                  {e.allocation_traveler_name && <div className="proof-row"><span>المسافر</span><b>{e.allocation_traveler_name}</b></div>}
                  <div className="proof-row"><span>تاريخ العملية (الخادم)</span><b>{fmtFull(e.signed_at)}</b></div>
                  <div className="proof-row"><span>طريقة التوقيع</span><b>{e.method_label}</b></div>
                </div>

                <div className="proof-box">
                  <div className="proof-box-title">بيانات الموقّع</div>
                  <div className="proof-row"><span>الاسم</span><b>{e.signer_name}</b></div>
                  <div className="proof-row">
                    <span>الصفة</span>
                    <b>
                      {e.signer_type === 'representative'
                        ? `${e.signer_role} — نائب عن الزبون${e.on_behalf_of ? `: ${e.on_behalf_of}` : ''}`
                        : (e.signer_role || (e.signer_type === 'customer' ? 'الزبون' : 'المسافر'))}
                    </b>
                  </div>
                  {e.signer_phone && <div className="proof-row"><span>الهاتف</span><b dir="ltr">{e.signer_phone}</b></div>}
                </div>
              </div>

              <div className="proof-sig-block">
                <div className="proof-sig-label">توقيع المستلم</div>
                <div className="proof-sig-box">
                  {e.signature_data_url
                    ? <img className="proof-sig-img" src={e.signature_data_url} alt="التوقيع" />
                    : <span className="muted small">صورة التوقيع غير متاحة</span>}
                </div>
              </div>

              <div className="proof-employee">
                <div className="proof-row"><span>الموظف المسؤول عن العملية</span><b>{e.employee?.name || '—'}{e.employee?.role ? ` — ${e.employee.role}` : ''}</b></div>
                <div className="proof-row"><span>المكتب</span><b>{e.office?.name || 'ChinaDz'}</b></div>
              </div>

              <div className="proof-foot">
                <div>هذا الإثبات أُنشئ تلقائيًا من نظام ChinaDz عند حفظ التوقيع، ويعتبر إثبات استلام إلكترونيًا داخل النظام.</div>
                <div>التوقيع المرسوم على الشاشة ليس توقيعًا رقميًا موثقًا بشهادة إلكترونية أو اعتماد قانوني رسمي.</div>
              </div>
            </div>

            <div className="modal-actions no-print">
              <button type="button" className="btn" onClick={onClose}>إغلاق</button>
              <button type="button" className="btn primary" onClick={() => window.print()}>🖨 طباعة / حفظ PDF</button>
            </div>
            <div className="small muted no-print" style={{ marginTop: '0.5rem', textAlign: 'center' }}>
              لتنزيل PDF: اضغط «طباعة / حفظ PDF» ثم اختر «حفظ كـ PDF» في نافذة الطباعة (ورقة A4).
            </div>
          </>
        )}
      </Modal>
    </div>,
    document.body
  )
}
