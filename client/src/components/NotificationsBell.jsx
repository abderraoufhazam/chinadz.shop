import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import api from '../api'
import { useAuth } from '../AuthContext'

export default function NotificationsBell() {
  const { user } = useAuth()
  const nav = useNavigate()
  const [items, setItems] = useState([])
  const [unread, setUnread] = useState(0)
  const [open, setOpen] = useState(false)
  const load = () => api.get('/subscriptions/notifications').then((r) => { setItems(r.data.notifications || []); setUnread(r.data.unread || 0) }).catch(() => {})
  useEffect(() => { if (user?.office_id) load() }, [user])
  if (!user?.office_id) return null
  const markRead = (id) => api.post('/subscriptions/notifications/' + id + '/read').then(load)
  const markAll = () => api.post('/subscriptions/notifications/read-all').then(load)
  const clickNotif = (n) => {
    markRead(n.id)
    if (n.shipment_id) {
      const path = user.branch === 'algeria' ? '/algeria' : '/china'
      nav(path + '?open=' + n.shipment_id)
    }
  }
  return (
    <div className="notif-wrap">
      <button className="btn ghost sm" onClick={() => setOpen((v) => !v)} title="الإشعارات">
        🔔{unread > 0 && <span className="notif-badge">{unread}</span>}
      </button>
      {open && (
        <div className="notif-menu">
          <div className="notif-head">
            <b>الإشعارات</b>
            <button className="btn sm" onClick={markAll}>تحديد الكل كمقروء</button>
          </div>
          {items.length === 0
            ? <div className="small muted" style={{ padding: '1rem', textAlign: 'center' }}>لا إشعارات</div>
            : items.map((n) => (
              <div key={n.id} className={`notif-item ${n.read ? '' : 'unread'}`} onClick={() => clickNotif(n)}>
                <div className="notif-title">{n.title}</div>
                <div className="small muted">{n.body}</div>
                <div className="small muted" dir="ltr">{new Date(n.created_at).toLocaleString()}</div>
              </div>
            ))}
        </div>
      )}
    </div>
  )
}
