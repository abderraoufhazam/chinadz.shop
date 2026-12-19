import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useAuth } from '../AuthContext'
import { Modal, fmt, fmtDate, imgSrc } from './ui'

export default function Invoice({ shipment, type, allocation, onClose }) {
  const { user } = useAuth()
  // تمييز جسم الصفحة أثناء فتح الفاتورة: قواعد الطباعة العازلة تُطبَّق فقط عند وجود فاتورة
  useEffect(() => {
    document.body.classList.add('invoice-print-active')
    return () => document.body.classList.remove('invoice-print-active')
  }, [])
  const office = user?.office || {}
  const isClient = type === 'client'
  const a = allocation || null

  const brandPrimary = office.brand_primary || ''
  const brandSecondary = office.brand_secondary || ''
  const invStyle = brandPrimary ? { '--inv-brand': brandPrimary } : undefined
  const invHeaderStyle = (brandPrimary || brandSecondary)
    ? { background: `linear-gradient(135deg, ${brandPrimary || '#2563eb'}, ${brandSecondary || '#60a5fa'})` }
    : undefined
  const contactPhone = office.phone || ''
  const contactWhatsapp = office.brand_whatsapp || ''
  const contactAddress = office.brand_address || ''

  const price = isClient ? (shipment.client_total_final || 0) : (a ? (a.total || 0) : (shipment.traveler_total || 0))
  const personName = isClient ? shipment.client_name : (a ? a.traveler_name : shipment.traveler_name)
  const personPhone = isClient
    ? shipment.client_phone
    : (a ? (a.traveler_phone_algeria || a.traveler_phone_china) : (shipment.traveler_phone_algeria || shipment.traveler_phone_china))
  const personPassport = isClient ? null : (a ? a.traveler_passport : shipment.traveler_passport)
  const mode = isClient ? shipment.client_mode : (a ? a.mode : shipment.traveler_mode)
  const rate = isClient ? shipment.client_rate : (a ? a.rate : shipment.traveler_rate)
  const pieces = a ? a.pieces : shipment.pieces
  const weight = a ? a.weight_kg : shipment.weight_kg
  const piecePrice = a ? a.piece_price : null
  const rateUnit = mode === 'per_piece' ? 'دج / قطعة' : 'دج / كلغ'
  const date = fmtDate(shipment.created_at)
  const codeLine = a ? `${shipment.code} • ${a.code}` : shipment.code

  return createPortal(
    <div className="invoice-print-portal">
    <Modal title={isClient ? 'فاتورة الزبون' : 'فاتورة المسافر'} onClose={onClose}>
      <div className="invoice-sheet" dir="rtl" style={invStyle}>
        <div className="inv-header" style={invHeaderStyle}>
          <div className="inv-brand">
            {office.logo ? <img className="inv-logo" src={imgSrc(office.logo)} alt={office.name || 'شعار'} /> : <span className="inv-logo-fallback">CD</span>}
            <div>
              <div className="inv-office-name">{office.name || 'ChinaDz'}</div>
              <div className="inv-office-sub">منصة شحن السلع من الصين إلى الجزائر</div>
            </div>
          </div>
          <div className="inv-type">{isClient ? 'فاتورة الزبون' : 'فاتورة المسافر'}</div>
        </div>

        {(contactPhone || contactWhatsapp || contactAddress) && (
          <div className="inv-contact">
            {contactPhone && <span dir="ltr">📞 {contactPhone}</span>}
            {contactWhatsapp && <span dir="ltr">💬 {contactWhatsapp}</span>}
            {contactAddress && <span>📍 {contactAddress}</span>}
          </div>
        )}

        <div className="inv-meta">
          <span>رقم: <b dir="ltr">{codeLine}</b></span>
          <span>{date}</span>
        </div>

        <div className="inv-rows">
          <div className="inv-row"><span className="k">{isClient ? 'الزبون' : 'المسافر'}</span><span>{personName || '—'}</span></div>
          <div className="inv-row"><span className="k">الهاتف</span><span dir="ltr">{personPhone || '—'}</span></div>
          {isClient && <div className="inv-row"><span className="k">كود الزبون</span><span dir="ltr">{shipment.client_code || '—'}</span></div>}
          {!isClient && personPassport && <div className="inv-row"><span className="k">الجواز</span><span dir="ltr">{personPassport}</span></div>}
          <div className="inv-row"><span className="k">السلعة</span><span>{shipment.description || '—'}</span></div>
          <div className="inv-row"><span className="k">القطع / الوزن</span><span>{pieces || '—'} قطعة • {weight || '—'} كلغ</span></div>
          <div className="inv-row"><span className="k">التسعير</span><span>{mode === 'per_piece' ? 'بالقطعة' : 'بالكلغ'} — {fmt(rate || 0)} {rateUnit}</span></div>
          {!isClient && piecePrice ? <div className="inv-row"><span className="k">سعر القطعة</span><span>{fmt(piecePrice)}</span></div> : null}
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
    </div>,
    document.body
  )
}
