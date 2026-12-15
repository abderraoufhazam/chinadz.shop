import { useEffect, useState } from 'react'
import { useAuth } from '../AuthContext'

// يظهر فقط خلال آخر 7 أيام من الاشتراك، مع نقطة لون متغيّرة
export default function SubscriptionCountdown() {
  const { sub } = useAuth()
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  if (!sub || sub.status !== 'active' || !sub.subscription?.end_date) return null
  const diff = new Date(sub.subscription.end_date).getTime() - now
  if (diff > 7 * 86400000 || diff <= 0) return null
  const days = Math.floor(diff / 86400000)
  const hours = Math.floor((diff % 86400000) / 3600000)
  const mins = Math.floor((diff % 3600000) / 60000)
  const secs = Math.floor((diff % 60000) / 1000)
  let dot = 'orange'
  if (days >= 1 && days < 4) dot = 'red'
  else if (days < 1) dot = 'red blink'
  return (
    <div className="sub-countdown" title="الوقت المتبقي على انتهاء الاشتراك">
      <span className={`sub-dot ${dot}`} />
      <span className="sub-cd-label">ينتهي الاشتراك خلال</span>
      <span className="sub-cd" dir="ltr">
        {days > 0 && <b>{days}</b>}{days > 0 && <i>ي</i>}
        {String(hours).padStart(2, '0')}:{String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
      </span>
    </div>
  )
}
