import { useState } from 'react'
import SubscriptionModal from './SubscriptionModal'

// خانة «اشتراكك» فقط في القائمة الجانبية — عند الضغط تفتح النافذة
export default function SubscriptionInfo() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <div className="sub-info sub-info-click" role="button" onClick={() => setOpen(true)}>
        <div className="sub-info-title">📋 اشتراكك</div>
        <div className="small muted">اضغط لعرض التفاصيل</div>
      </div>
      {open && <SubscriptionModal onClose={() => setOpen(false)} />}
    </>
  )
}
