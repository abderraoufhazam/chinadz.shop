import { useEffect, useState } from 'react'
import api from '../api'
import { useAuth } from '../AuthContext'

export default function ExpiredPage() {
  const { logout } = useAuth()
  const [s, setS] = useState({ phone: '', whatsapp: '', email: '' })
  useEffect(() => { api.get('/subscriptions/settings').then((r) => setS(r.data.settings || {})).catch(() => {}) }, [])
  const wa = s.whatsapp ? 'https://wa.me/' + String(s.whatsapp).replace(/\D/g, '') : null
  return (
    <div className="expired-page">
      <div className="expired-card">
        <div className="expired-icon">⏳</div>
        <h1>انتهى اشتراك مكتبكم</h1>
        <p className="expired-lead">انتهت مدة اشتراككم في منصة ChinaDz، ولا يمكنكم متابعة العمل حاليًا.</p>
        <p className="muted">للاستمرار في استخدام المنصة ومتابعة عمليات الشحن وإدارة الطرود، يرجى التواصل مع إدارة المنصة لتجديد الاشتراك.</p>
        <div className="expired-contact">
          {s.phone && <a className="btn" href={'tel:' + s.phone}>📞 <span dir="ltr">{s.phone}</span></a>}
          {wa && <a className="btn primary" href={wa} target="_blank" rel="noreferrer">💬 WhatsApp</a>}
          {s.email && <a className="btn" href={'mailto:' + s.email}>✉️ <span dir="ltr">{s.email}</span></a>}
        </div>
        <p className="small muted">للاستفسار أو تجديد الاشتراك أو طلب اشتراك جديد، يرجى التواصل مع إدارة ChinaDz.</p>
        <button className="btn ghost" onClick={logout}>تسجيل الخروج</button>
      </div>
    </div>
  )
}
