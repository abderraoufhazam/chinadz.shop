import { Routes, Route, Navigate } from 'react-router-dom'
import { useAuth } from './AuthContext'
import Layout from './components/Layout'
import Login from './pages/Login'
import Track from './pages/Track'
import ChinaOffice from './pages/ChinaOffice'
import AlgeriaOffice from './pages/AlgeriaOffice'
import TravelerHome from './pages/TravelerHome'
import AdminPanel from './pages/AdminPanel'

function homeOf(user) {
  if (!user) return '/login'
  if (user.role === 'admin') return '/admin'
  if (user.role === 'traveler') return '/traveler'
  if (user.branch === 'algeria') return '/algeria'
  return '/china'
}

export default function App() {
  const { user, loading } = useAuth()
  if (loading) return <div className="loading-screen">جاري التحميل…</div>
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to={homeOf(user)} replace /> : <Login />} />
      <Route path="/track/:code" element={<Track />} />
      <Route element={<Layout />}>
        <Route path="/china" element={<ChinaOffice />} />
        <Route path="/algeria" element={<AlgeriaOffice />} />
        <Route path="/traveler" element={<TravelerHome />} />
        <Route path="/admin" element={<AdminPanel />} />
      </Route>
      <Route path="*" element={<Navigate to={homeOf(user)} replace />} />
    </Routes>
  )
}
