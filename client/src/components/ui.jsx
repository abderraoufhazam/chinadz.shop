import { useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../AuthContext'

export const ROLE_LABELS = {
  admin: 'إدارة المنصة',
  manager: 'مدير مكتب',
  staff: 'موظف مكتب',
  traveler: 'مسافر',
  client: 'زبون'
}

export const fmt = (n) => `${new Intl.NumberFormat('ar-DZ').format(Math.round(Number(n) || 0))} دج`

export const imgSrc = (p) => {
  if (!p) return ''
  const s = String(p)
  if (s.startsWith('data:') || s.startsWith('http')) return s
  return `/uploads/${s}`
}

export const fmtDate = (s) => {
  if (!s) return '—'
  const d = new Date(String(s).replace(' ', 'T'))
  if (isNaN(d)) return s
  return d.toLocaleDateString('ar-DZ', { year: 'numeric', month: 'long', day: 'numeric' })
}

export const statusColor = (s) => {
  if (s === 'delivered') return 'green'
  if (['seized', 'lost', 'damaged'].includes(s)) return 'red'
  if (['in_transit', 'arrived'].includes(s)) return 'amber'
  if (s === 'assigned') return 'blue'
  return 'gray'
}

export function Require({ roles, children }) {
  const { user } = useAuth()
  if (!user || !roles.includes(user.role)) return <Navigate to="/" replace />
  return children
}

export function Card({ children, style }) {
  return <div className="card" style={style}>{children}</div>
}

export function Badge({ color = 'gray', children }) {
  return <span className={`badge ${color}`}>{children}</span>
}

export function Stat({ label, value, color }) {
  return (
    <Card>
      <div className="stat">
        <span className="label">{label}</span>
        <span className={`value ${color || ''}`}>{value}</span>
      </div>
    </Card>
  )
}

export function Field({ label, children }) {
  return <div className="field"><label>{label}</label>{children}</div>
}

export function Empty({ text = 'لا توجد بيانات بعد' }) {
  return <div className="empty">{text}</div>
}

export function EyeIcon({ closed }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display: 'block' }}>
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
      {closed && <line x1="2" y1="2" x2="22" y2="22" />}
    </svg>
  )
}

export function ErrorBox({ children }) {
  if (!children) return null
  return <div className="error-box">{children}</div>
}

export function SuccessBox({ children }) {
  if (!children) return null
  return <div className="success-box">{children}</div>
}

export function Modal({ title, onClose, children, wide }) {
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`}>
        <div className="modal-head">
          <h2 style={{ margin: 0 }}>{title}</h2>
          <button className="btn ghost" onClick={onClose}>✕</button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function Spinner() {
  return <div className="loading-screen">جاري التحميل…</div>
}

export function Menu({ label = '⋮', items }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="menu-wrap">
      <button className="btn sm" onClick={(e) => { e.stopPropagation(); setOpen(!open) }} title="المزيد">{label}</button>
      {open && (
        <>
          <div className="menu-backdrop" onClick={(e) => { e.stopPropagation(); setOpen(false) }} />
          <div className="menu-pop" onClick={(e) => e.stopPropagation()}>
            {items.map((it, i) => (
              <button key={i} className={it.danger ? 'danger' : ''} onClick={() => { setOpen(false); it.onClick && it.onClick() }}>
                <span>{it.icon || ''}</span> {it.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

export function RatingStars({ value = 0, onRate }) {
  const [hover, setHover] = useState(0)
  return (
    <div className="flex" style={{ gap: 2 }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <span
          key={n}
          onClick={() => onRate && onRate(n)}
          onMouseEnter={() => onRate && setHover(n)}
          onMouseLeave={() => setHover(0)}
          style={{ cursor: onRate ? 'pointer' : 'default', fontSize: '1.3rem', color: n <= (hover || value || 0) ? '#f59e0b' : '#d1d5db' }}
        >
          ★
        </span>
      ))}
    </div>
  )
}
