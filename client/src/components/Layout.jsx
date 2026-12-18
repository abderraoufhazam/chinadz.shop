import { useEffect, useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../AuthContext'
import { usePrices } from '../PriceContext'
import { EyeIcon } from './ui'
import BusinessSummary from './BusinessSummary'
import Settings from './Settings'
import SubscriptionCountdown from './SubscriptionCountdown'
import NotificationsBell from './NotificationsBell'
import FullscreenButton from './FullscreenButton'

export default function Layout() {
  const { user, logout } = useAuth()
  const { showPrices, togglePrices } = usePrices()
  const [showSummary, setShowSummary] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const isOffice = user && (user.role === 'manager' || user.role === 'staff')

  useEffect(() => {
    const h = () => setShowSettings(true)
    window.addEventListener('open-settings', h)
    return () => window.removeEventListener('open-settings', h)
  }, [])
  const isAdmin = user?.role === 'admin'
  const isTraveler = user?.role === 'traveler'
  const canChina = ['china', 'all'].includes(user?.branch)
  const canAlgeria = ['algeria', 'all'].includes(user?.branch)
  const roleTag = isAdmin ? 'الإدارة' : isTraveler ? 'مسافر' : user?.branch === 'china' ? 'مكتب الصين' : user?.branch === 'algeria' ? 'مكتب الجزائر' : 'الإدارة'
  const brandStyle = isOffice && user?.office && (user.office.brand_primary || user.office.brand_secondary)
    ? { '--brand-primary': user.office.brand_primary || '#2563eb', '--brand-secondary': user.office.brand_secondary || '#60a5fa' }
    : undefined

  return (
    <>
      <div className="topbar" style={brandStyle}>
        <div className="brand">
          {user?.office?.logo ? <img src={user.office.logo} alt="" className="topbar-logo" /> : <span className="logo">CD</span>}
          <span>{user?.office?.name || 'ChinaDz'}</span>
        </div>
        <nav className="nav">
          {isAdmin && <NavLink to="/admin">لوحة التحكم</NavLink>}
          {isAdmin && <NavLink to="/platform">لوحة المالك</NavLink>}
          {isTraveler && <NavLink to="/traveler">شحناتي</NavLink>}
          {canChina && <NavLink to="/china">مكتب الصين</NavLink>}
          {canAlgeria && <NavLink to="/algeria">مكتب الجزائر</NavLink>}
          {isOffice && canChina && <NavLink to="/warehouse">المخزن</NavLink>}
          {isOffice && <NavLink to="/stats">الإحصائيات</NavLink>}
          {isOffice && <NavLink to="/branding">🎨 الهوية التجارية</NavLink>}
        </nav>
        <div className="spacer" />
        {canChina && isOffice && <SubscriptionCountdown />}
        {isOffice && <NotificationsBell />}
        {canChina && isOffice && <FullscreenButton />}
        {isOffice && <button className="btn ghost sm" onClick={() => setShowSummary(true)} title="ملخص الأعمال والربح الصافي">📊</button>}
        <button className="btn ghost sm" onClick={togglePrices} title={showPrices ? 'إخفاء الأسعار' : 'إظهار الأسعار'}>
          <EyeIcon closed={!showPrices} />
        </button>
        <div className="user-chip">
          <span className="avatar">{(user?.name || '؟').trim().slice(0, 1)}</span>
          <div style={{ lineHeight: 1.15 }}>
            <div style={{ fontWeight: 700 }}>{user?.name}</div>
            <span className="role-tag">{roleTag}</span>
          </div>
          {((isOffice && canChina) || isTraveler) && <button className="btn ghost sm" onClick={() => setShowSettings(true)} title="الإعدادات">⚙️</button>}
          <button className="btn sm logout-btn" onClick={logout} title="تسجيل الخروج">🚪 تسجيل الخروج</button>
        </div>
      </div>
      <div className="container" style={brandStyle}>
        <Outlet />
      </div>
      {showSummary && <BusinessSummary onClose={() => setShowSummary(false)} />}
      {showSettings && <Settings onClose={() => setShowSettings(false)} />}
    </>
  )
}
