import { Modal, fmt, fmtDate } from './ui'

export default function Invoice({ shipment, type, onClose }) {
  const isClient = type === 'client'
  const price = isClient ? (shipment.client_total_final || 0) : (shipment.traveler_total || 0)
  const personName = isClient ? shipment.client_name : shipment.traveler_name
  const personPhone = isClient ? shipment.client_phone : (shipment.traveler_phone_algeria || shipment.traveler_phone_china)
  const mode = isClient ? shipment.client_mode : shipment.traveler_mode
  const rate = isClient ? shipment.client_rate : shipment.traveler_rate
  const rateUnit = mode === 'per_piece' ? 'دج / قطعة' : 'دج / كلغ'
  const date = fmtDate(shipment.created_at)

  return (
    <Modal title={isClient ? 'فاتورة الزبون' : 'فاتورة المسافر'} onClose={onClose} wide>
      <div className="invoice-sheet" dir="rtl">
        <div className="invoice-head">
          <div className="invoice-brand">
            <span className="logo">CD</span>
            <div>
              <div className="brand-name">ChinaDz</div>
              <div className="brand-sub">منصة شحن السلع من الصين إلى الجزائر</div>
            </div>
          </div>
          <div className="invoice-title">{isClient ? 'فاتورة الزبون' : 'فاتورة المسافر'}</div>
        </div>

        <div className="invoice-meta">
          <div>رقم الفاتورة: <b dir="ltr">{shipment.code}</b></div>
          <div>التاريخ: {date}</div>
        </div>

        <table className="invoice-table">
          <tbody>
            <tr><td className="k">{isClient ? 'اسم الزبون' : 'اسم المسافر'}</td><td>{personName || '—'}</td></tr>
            <tr><td className="k">الهاتف</td><td dir="ltr">{personPhone || '—'}</td></tr>
            {isClient && <tr><td className="k">كود الزبون</td><td dir="ltr">{shipment.client_code || '—'}</td></tr>}
            {!isClient && <tr><td className="k">رقم الجواز</td><td dir="ltr">{shipment.traveler_passport || '—'}</td></tr>}
            <tr><td className="k">وصف السلعة</td><td>{shipment.description || '—'}</td></tr>
            <tr><td className="k">عدد القطع</td><td>{shipment.pieces || '—'}</td></tr>
            <tr><td className="k">الوزن</td><td>{shipment.weight_kg ? shipment.weight_kg + ' كلغ' : '—'}</td></tr>
            <tr><td className="k">نوع التسعير</td><td>{mode === 'per_piece' ? 'بالقطعة' : 'بالكيلوغرام'}</td></tr>
            <tr><td className="k">سعر الوحدة</td><td>{fmt(rate || 0)} {rateUnit}</td></tr>
          </tbody>
        </table>

        <div className="invoice-total-row">
          <span>المبلغ الإجمالي</span>
          <span className="invoice-amount">{fmt(price)}</span>
        </div>

        <div className="invoice-foot">شكرًا لتعاملكم مع ChinaDz • رقم السلعة: <b dir="ltr">{shipment.code}</b></div>
      </div>

      <div className="modal-actions no-print">
        <button className="btn" onClick={onClose}>إغلاق</button>
        <button className="btn primary" onClick={() => window.print()}>🖨 طباعة</button>
      </div>
    </Modal>
  )
}
