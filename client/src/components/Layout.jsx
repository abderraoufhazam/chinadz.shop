import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../AuthContext'

export default function Layout() {
  const { user, logout } = useAuth()
  const isAdmin = user?.role === 'admin'
  const isTraveler = user?.role === 'traveler'
  const canChina = ['china', 'all'].includes(user?.branch)
  const canAlgeria = ['algeria', 'all'].includes(user?.branch)
  const roleTag = isAdmin ? 'الإدارة' : isTraveler ? 'مسافر' : user?.branch === 'china' ? 'مكتب الصين' : user?.branch === 'algeria' ? 'مكتب الجزائر' : 'الإدارة'

  return (
    <>
      <div className="topbar">
        <div className="brand">
          {user?.office?.logo ? <img src={user.office.logo} alt="" className="topbar-logo" /> : <span className="logo">CD</span>}
          <span>{user?.office?.name || 'ChinaDz'}</span>
        </div>
        <nav className="nav">
          {isAdmin && <NavLink to="/admin">لوحة التحكم</NavLink>}
          {isTraveler && <NavLink to="/traveler">شحناتي</NavLink>}
          {canChina && <NavLink to="/china">مكتب الصين</NavLink>}
          {canAlgeria && <NavLink to="/algeria">مكتب الجزائر</NavLink>}
        </nav>
        <div className="spacer" />
        <div className="user-chip">
          <span className="avatar">{(user?.name || '؟').trim().slice(0, 1)}</span>
          <div style={{ lineHeight: 1.15 }}>
            <div style={{ fontWeight: 700 }}>{user?.name}</div>
            <span className="role-tag">{roleTag}</span>
          </div>
          <button className="btn sm logout-btn" onClick={logout} title="تسجيل الخروج">🚪 تسجيل الخروج</button>
        </div>
      </div>
      <div className="container">
        <Outlet />
      </div>
    </>
  )
}
