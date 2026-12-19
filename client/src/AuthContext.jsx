import { createContext, useContext, useEffect, useState } from 'react'
import api from './api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [sub, setSub] = useState(null)
  const [needsActivation, setNeedsActivation] = useState(false)
  const [activationReady, setActivationReady] = useState(false)
  const [loading, setLoading] = useState(true)

  const applySub = (d) => setSub(d ? { status: d.subscription_status, subscription: d.subscription, days_left: d.days_left || 0 } : null)

  const applyMe = (d) => {
    if (d.needs_activation) {
      // مكتب معلّق: نُبقي المستخدم في الحالة لعرض شاشة التفعيل بدل فقدان الجلسة/الحلقة اللانهائية
      setNeedsActivation(true)
      setActivationReady(!!d.activation_ready)
      setUser(d.user)
      localStorage.setItem('chinadz_user', JSON.stringify(d.user))
      applySub(null)
    } else {
      setNeedsActivation(false)
      setActivationReady(false)
      setUser(d.user)
      localStorage.setItem('chinadz_user', JSON.stringify(d.user))
      applySub(d)
    }
  }

  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search)
    const urlToken = urlParams.get('token')
    if (urlToken) {
      localStorage.setItem('chinadz_token', urlToken)
      window.history.replaceState({}, '', window.location.pathname)
    }
    const token = localStorage.getItem('chinadz_token')
    const saved = localStorage.getItem('chinadz_user')
    if (saved) {
      try { setUser(JSON.parse(saved)) } catch {}
    }
    if (token) {
      api.get('/auth/me')
        .then((r) => applyMe(r.data))
        .catch((e) => {
          // جلسة منتهية/ملغاة: لا تُبقِ مستخدمًا وهميًا في الواجهة
          if (e?.response?.status === 401) {
            localStorage.removeItem('chinadz_token')
            localStorage.removeItem('chinadz_user')
            setUser(null)
            setNeedsActivation(false)
          }
        })
        .finally(() => setLoading(false))
    } else {
      setLoading(false)
    }
  }, [])

  const login = async (phone, password, code) => {
    const r = await api.post('/auth/login', { phone, password, code: code || undefined })
    localStorage.setItem('chinadz_token', r.data.token)
    if (r.data.needs_activation) {
      setUser(r.data.user)
      localStorage.setItem('chinadz_user', JSON.stringify(r.data.user))
      setNeedsActivation(true)
      setActivationReady(!!r.data.activation_ready)
      applySub(null)
    } else {
      setNeedsActivation(false)
      setActivationReady(false)
      localStorage.setItem('chinadz_user', JSON.stringify(r.data.user))
      setUser(r.data.user)
      applySub(r.data)
    }
    return r.data
  }

  const refreshSub = async () => {
    try {
      const r = await api.get('/subscriptions/mine')
      setSub({ status: r.data.subscription_status, subscription: r.data.subscription, days_left: r.data.days_left || 0 })
      return r.data
    } catch { return null }
  }

  // إعادة قراءة حالة المستخدم/المكتب (تُستخدم بعد التفعيل أو تغيّر حالة المكتب)
  const refreshMe = async () => {
    try {
      const r = await api.get('/auth/me')
      applyMe(r.data)
      return r.data
    } catch { return null }
  }

  const register = async (payload) => {
    const r = await api.post('/auth/register', payload)
    localStorage.setItem('chinadz_token', r.data.token)
    localStorage.setItem('chinadz_user', JSON.stringify(r.data.user))
    setUser(r.data.user)
    return r.data.user
  }

  const logout = () => {
    localStorage.removeItem('chinadz_token')
    localStorage.removeItem('chinadz_user')
    setUser(null)
    setNeedsActivation(false)
    window.location.href = '/login'
  }

  return (
    <AuthContext.Provider value={{ user, sub, loading, login, register, logout, setUser, refreshSub, needsActivation, activationReady, refreshMe }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
