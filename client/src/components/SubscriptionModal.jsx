import { useEffect, useState } from 'react'
import api from '../api'
import { useAuth } from '../AuthContext'
import { ErrorBox, Modal, fmt, fmtDate } from './ui'

// نافذة الاشتراك (وسط الشاشة): تفاصيل ← عروض التجديد ← رسالة التأكيد مع التواصل
export default function SubscriptionModal({ onClose }) {
  const { refreshSub } = useAuth()
  const [step, setStep] = useState('details')
  const [subs, setSubs] = useState([])
  const [settings, setSettings] = useState({ phone: '', whatsapp: '', email: '', price_3m: 0, price_6m: 0, price_12m: 0 })
  const [renewMonths, setRenewMonths] = useState(3)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    api.get('/subscriptions/mine').then((r) => setSubs(r.data.subscriptions || [])).catch(() => {})
    api.get('/subscriptions/settings').then((r) => setSettings(r.data.settings || {})).catch(() => {})
  }, [])

  const submitRenew = async () => {
    setErr(''); setBusy(true)
    try {
      await api.post('/subscriptions/renew', { months: renewMonths })
      if (refreshSub) await refreshSub()
      setStep('success')
    } catch (e2) { setErr(e2.response?.data?.error || 'خطأ') } finally { setBusy(false) }
  }

  const monthly = (Number(settings.price_3m) || 0) / 3
  const plans = [
    { m: 3, label: '3 أشهر', price: Number(settings.price_3m) || 0, special: false },
    { m: 6, label: '6 أشهر', price: Number(settings.price_6m) || 0, special: false },
    { m: 12, label: 'سنة كاملة', price: Number(settings.price_12m) || 0, special: true }
  ]
  const wa = settings.whatsapp ? 'https://wa.me/' + String(settings.whatsapp).replace(/\D/g, '') : null

  return (
    <Modal title="📋 اشتراكك" onClose={onClose} wide>
      <ErrorBox>{err}</ErrorBox>

      {step === 'details' && (
        <>
          {subs.length === 0 ? (
            <div className="small muted mb">لا يوجد اشتراك نشط.</div>
          ) : subs.map((s, i) => (
            <div key={s.id} className="sub-info-block">
              <div className="sub-info-label">{i === 0 ? '● الاشتراك الحالي' : '○ الاشتراك القادم'}</div>
              <div className="sub-info-row"><span>النوع</span><b>{s.plan_label || (s.plan_months ? s.plan_months + ' شهر' : '—')}</b></div>
              <div className="sub-info-row"><span>تاريخ البداية</span><b dir="ltr">{fmtDate(s.start_date)}</b></div>
              <div className="sub-info-row"><span>تاريخ النهاية</span><b dir="ltr">{fmtDate(s.end_date)}</b></div>
            </div>
          ))}
          <button className="btn primary mt" style={{ width: '100%' }} onClick={() => setStep('plans')}>🔄 تجديد الاشتراك</button>
        </>
      )}

      {step === 'plans' && (
        <>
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
          <div className="small muted mb">عند التجديد قبل انتهاء اشتراكك، تُضاف المدة الجديدة بعد نهاية الحالية (لا تخسر الأيام المتبقية).</div>
          <div className="modal-actions">
            <button className="btn" onClick={() => setStep('details')}>رجوع</button>
            <button className="btn primary" onClick={submitRenew} disabled={busy}>{busy ? 'انتظار…' : 'تأكيد'}</button>
          </div>
        </>
      )}

      {step === 'success' && (
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: '2.4rem' }}>✅</div>
          <h3 style={{ margin: '0.5rem 0' }}>تم إرسال طلب التجديد</h3>
          <p className="muted" style={{ margin: '0 0 1rem' }}>قم بالتواصل مع المدير لتأكيد الدفع وتفعيل الاشتراك.</p>
          <div className="expired-contact">
            {settings.phone && <a className="btn" href={'tel:' + settings.phone}>📞 <span dir="ltr">{settings.phone}</span></a>}
            {wa && <a className="btn primary" href={wa} target="_blank" rel="noreferrer">💬 WhatsApp</a>}
            {settings.email && <a className="btn" href={'mailto:' + settings.email}>✉️ <span dir="ltr">{settings.email}</span></a>}
          </div>
          <button className="btn mt" onClick={onClose}>إغلاق</button>
        </div>
      )}
    </Modal>
  )
}
