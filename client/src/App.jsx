import { Routes, Route, Navigate } from 'react-router-dom'
import { useAuth } from './AuthContext'
import Layout from './components/Layout'
import Login from './pages/Login'
import Track from './pages/Track'
import ChinaOffice from './pages/ChinaOffice'
import AlgeriaOffice from './pages/AlgeriaOffice'
import TravelerHome from './pages/TravelerHome'
import AdminPanel from './pages/AdminPanel'
import Stats from './pages/Stats'
import PlatformDashboard from './pages/PlatformDashboard'
import Warehouse from './pages/Warehouse'
import Branding from './pages/Branding'
import ExpiredPage from './components/ExpiredPage'

function homeOf(user) {
  if (!user) return '/login'
  if (user.role === 'admin') return '/admin'
  if (user.role === 'traveler') return '/traveler'
  if (user.branch === 'algeria') return '/algeria'
  return '/china'
}

// بوابة مكتب الصين: إن انتهى/غاب الاشتراك تُعرض صفحة الانتهاء بدل اللوحة
function ChinaGate() {
  const { user, sub } = useAuth()
  const isChina = user && (user.role === 'manager' || user.role === 'staff') && user.branch !== 'algeria'
  if (isChina && sub && sub.status && sub.status !== 'active') return <ExpiredPage />
  return <ChinaOffice />
}

export default function App() {
  const { user, loading } = useAuth()
  if (loading) return <div className="loading-screen">جاري التحميل…</div>
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to={homeOf(user)} replace /> : <Login />} />
      <Route path="/track" element={<Track />} />
      <Route path="/track/:code" element={<Track />} />
      <Route element={<Layout />}>
        <Route path="/china" element={<ChinaGate />} />
        <Route path="/algeria" element={<AlgeriaOffice />} />
        <Route path="/traveler" element={<TravelerHome />} />
        <Route path="/admin" element={<AdminPanel />} />
        <Route path="/stats" element={<Stats />} />
        <Route path="/warehouse" element={<Warehouse />} />
        <Route path="/branding" element={<Branding />} />
        <Route path="/platform" element={<PlatformDashboard />} />
      </Route>
      <Route path="*" element={<Navigate to={homeOf(user)} replace />} />
    </Routes>
  )
}
