import { useEffect, useState } from 'react'
import api from '../api'
import { ErrorBox, Modal, SuccessBox, fmt } from './ui'

// نافذة تجديد الاشتراك: تعرض الخطط والأسعار والخصم عند الضغط على «تجديد»
export default function RenewModal({ onClose }) {
  const [renewMonths, setRenewMonths] = useState(3)
  const [prices, setPrices] = useState({ price_3m: 0, price_6m: 0, price_12m: 0 })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')

  useEffect(() => { api.get('/subscriptions/settings').then((r) => setPrices(r.data.settings || {})).catch(() => {}) }, [])

  const submit = async () => {
    setErr(''); setOk(''); setBusy(true)
    try {
      const r = await api.post('/subscriptions/renew', { months: renewMonths })
      setOk(r.data.message || 'تم إرسال طلب التجديد')
      setTimeout(onClose, 1500)
    } catch (e2) { setErr(e2.response?.data?.error || 'خطأ') } finally { setBusy(false) }
  }

  const monthly = (Number(prices.price_3m) || 0) / 3
  const plans = [
    { m: 3, label: '3 أشهر', price: Number(prices.price_3m) || 0, special: false },
    { m: 6, label: '6 أشهر', price: Number(prices.price_6m) || 0, special: false },
    { m: 12, label: 'سنة كاملة', price: Number(prices.price_12m) || 0, special: true }
  ]

  return (
    <Modal title="🔄 تجديد الاشتراك" onClose={onClose}>
      <ErrorBox>{err}</ErrorBox>
      <SuccessBox>{ok}</SuccessBox>
      <div className="plan-grid">
        {plans.map((p) => {
          const full = monthly * p.m
          const discount = full > 0 && p.price < full ? Math.round((1 - p.price / full) * 100) : 0
          return (
            <div key={p.m} className={`plan-card ${renewMonths === p.m ? 'selected' : ''}`} onClick={() => setRenewMonths(p.m)}>
              <div className="plan-name">{p.label}</div>
              {p.special && <span className="plan-special">🎁 عرض خاص</span>}
              <div className="plan-price">{p.price > 0 ? fmt(p.price) : '—'} <small>دج</small></div>
              {discount > 0 && <div className="plan-discount">خصم {discount}%</div>}
            </div>
          )
        })}
      </div>
      <div className="small muted mb">عند التجديد قبل انتهاء اشتراكك، تُضاف المدة الجديدة بعد نهاية الحالية (لا تخسر الأيام المتبقية). بعد إرسال الطلب سيفعّله المدير بعد استلام الدفع.</div>
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>إلغاء</button>
        <button className="btn primary" onClick={submit} disabled={busy}>{busy ? 'انتظار…' : 'طلب التجديد'}</button>
      </div>
    </Modal>
  )
}
