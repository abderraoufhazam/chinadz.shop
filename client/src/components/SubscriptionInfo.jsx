import { useAuth } from '../AuthContext'
import { fmtDate } from './ui'

// بطاقة تعرض تفاصيل اشتراك المكتب (النوع، البداية، النهاية، المتبقي)
export default function SubscriptionInfo() {
  const { sub } = useAuth()
  if (!sub || !sub.subscription) return null
  const s = sub.subscription
  const days = sub.days_left || 0
  return (
    <div className="sub-info">
      <div className="sub-info-title">📋 اشتراكك</div>
      <div className="sub-info-row"><span>النوع</span><b>{s.plan_label || (s.plan_months ? s.plan_months + ' شهر' : '—')}</b></div>
      <div className="sub-info-row"><span>تاريخ البداية</span><b dir="ltr">{fmtDate(s.start_date)}</b></div>
      <div className="sub-info-row"><span>تاريخ النهاية</span><b dir="ltr">{fmtDate(s.end_date)}</b></div>
      {days > 0 && <div className="sub-info-row"><span>المتبقي</span><b>{days} يوم</b></div>}
    </div>
  )
}
