import { useAuth } from '../AuthContext'
import { Modal, fmt, fmtDate } from './ui'

export default function Invoice({ shipment, type, onClose }) {
  const { user } = useAuth()
  const office = user?.office || {}
  const isClient = type === 'client'
  const price = isClient ? (shipment.client_total_final || 0) : (shipment.traveler_total || 0)
  const personName = isClient ? shipment.client_name : shipment.traveler_name
  const personPhone = isClient ? shipment.client_phone : (shipment.traveler_phone_algeria || shipment.traveler_phone_china)
  const mode = isClient ? shipment.client_mode : shipment.traveler_mode
  const rate = isClient ? shipment.client_rate : shipment.traveler_rate
  const rateUnit = mode === 'per_piece' ? 'دج / قطعة' : 'دج / كلغ'
  const date = fmtDate(shipment.created_at)

  return (
    <Modal title={isClient ? 'فاتورة الزبون' : 'فاتورة المسافر'} onClose={onClose}>
      <div className="invoice-sheet" dir="rtl">
        <div className="inv-header">
          <div className="inv-brand">
            {office.logo ? <img className="inv-logo" src={office.logo} alt={office.name || 'شعار'} /> : <span className="inv-logo-fallback">CD</span>}
            <div>
              <div className="inv-office-name">{office.name || 'ChinaDz'}</div>
              <div className="inv-office-sub">منصة شحن السلع من الصين إلى الجزائر</div>
            </div>
          </div>
          <div className="inv-type">{isClient ? 'فاتورة الزبون' : 'فاتورة المسافر'}</div>
        </div>

        <div className="inv-meta">
          <span>رقم: <b dir="ltr">{shipment.code}</b></span>
          <span>{date}</span>
        </div>

        <div className="inv-rows">
          <div className="inv-row"><span className="k">{isClient ? 'الزبون' : 'المسافر'}</span><span>{personName || '—'}</span></div>
          <div className="inv-row"><span className="k">الهاتف</span><span dir="ltr">{personPhone || '—'}</span></div>
          {isClient && <div className="inv-row"><span className="k">كود الزبون</span><span dir="ltr">{shipment.client_code || '—'}</span></div>}
          {!isClient && <div className="inv-row"><span className="k">الجواز</span><span dir="ltr">{shipment.traveler_passport || '—'}</span></div>}
          <div className="inv-row"><span className="k">السلعة</span><span>{shipment.description || '—'}</span></div>
          <div className="inv-row"><span className="k">القطع / الوزن</span><span>{shipment.pieces || '—'} قطعة • {shipment.weight_kg || '—'} كلغ</span></div>
          <div className="inv-row"><span className="k">التسعير</span><span>{mode === 'per_piece' ? 'بالقطعة' : 'بالكلغ'} — {fmt(rate || 0)} {rateUnit}</span></div>
        </div>

        <div className="inv-total">
          <span>المبلغ الإجمالي</span>
          <span className="inv-amount">{fmt(price)}</span>
        </div>

        <div className="inv-foot">شكرًا لتعاملكم مع {office.name || 'ChinaDz'}</div>
      </div>

      <div className="modal-actions no-print">
        <button className="btn" onClick={onClose}>إغلاق</button>
        <button className="btn primary" onClick={() => window.print()}>🖨 طباعة</button>
      </div>
    </Modal>
  )
}
