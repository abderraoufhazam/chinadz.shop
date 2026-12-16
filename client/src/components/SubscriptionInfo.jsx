import { useEffect, useState } from 'react'
import api from '../api'
import { useAuth } from '../AuthContext'
import { fmtDate } from './ui'
import RenewModal from './RenewModal'

// بطاقة معلومات الاشتراك: تعرض الاشتراك الحالي + القادم (عند التجديد المبكر) + زر التجديد
export default function SubscriptionInfo() {
  const { sub, refreshSub } = useAuth()
  const [subs, setSubs] = useState([])
  const [showRenew, setShowRenew] = useState(false)

  const load = () => api.get('/subscriptions/mine').then((r) => setSubs(r.data.subscriptions || [])).catch(() => {})
  useEffect(() => { load() }, [sub])

  return (
    <div className="sub-info">
      <div className="sub-info-title">📋 اشتراكك</div>
      {subs.length === 0 ? (
        <div className="small muted">لا يوجد اشتراك نشط</div>
      ) : (
        subs.map((s, i) => (
          <div key={s.id} className="sub-info-block">
            <div className="sub-info-label">{i === 0 ? '● الاشتراك الحالي' : '○ الاشتراك القادم'}</div>
            <div className="sub-info-row"><span>النوع</span><b>{s.plan_label || (s.plan_months ? s.plan_months + ' شهر' : '—')}</b></div>
            <div className="sub-info-row"><span>البداية</span><b dir="ltr">{fmtDate(s.start_date)}</b></div>
            <div className="sub-info-row"><span>النهاية</span><b dir="ltr">{fmtDate(s.end_date)}</b></div>
          </div>
        ))
      )}
      <button className="btn sm primary" style={{ marginTop: '0.5rem', width: '100%' }} onClick={() => setShowRenew(true)}>🔄 تجديد الاشتراك</button>
      {showRenew && <RenewModal onClose={() => { setShowRenew(false); load(); refreshSub && refreshSub() }} />}
    </div>
  )
}
