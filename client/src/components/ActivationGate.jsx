import { useState } from 'react'
import api from '../api'
import { useAuth } from '../AuthContext'
import { ErrorBox, Field, SuccessBox } from './ui'

// شاشة تفعيل المكتب المعلّق: تعمل لكل من دخل بكلمة السر أو عبر Google (بدل حصرها في نموذج الدخول)
export default function ActivationGate() {
  const { user, activationReady, refreshMe, logout } = useAuth()
  const [code, setCode] = useState('')
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  const [busy, setBusy] = useState(false)

  const activate = async (e) => {
    e.preventDefault(); setErr(''); setOk(''); setBusy(true)
    try {
      await api.post('/auth/activate', { code })
      await refreshMe()
      window.location.href = '/'
    } catch (e2) {
      setErr(e2.response?.data?.error || 'تعذّر التفعيل — حاول مجددًا')
    } finally { setBusy(false) }
  }

  const refresh = async () => {
    setErr(''); setOk(''); setBusy(true)
    try {
      const d = await refreshMe()
      if (d && !d.needs_activation) window.location.href = '/'
      else setOk('لم يصدر كود التفعيل بعد — راجع إدارة المنصة')
    } catch { setErr('تعذّر تحديث الحالة') } finally { setBusy(false) }
  }

  return (
    <div className="login-page">
      <div className="login-box" style={{ maxWidth: 480 }}>
        <div className="brand">
          <span className="logo">CD</span>
          <div>
            <div className="brand-name">ChinaDz</div>
            <div className="brand-sub">تفعيل حساب المكتب</div>
          </div>
        </div>
        <ErrorBox>{err}</ErrorBox>
        <SuccessBox>{ok}</SuccessBox>
        <p className="smal" style={{ textAlign: 'center', lineHeight: 1.9 }}>
          مرحبًا <b>{user?.name || ''}</b><br />
          مكتب <b>{user?.office?.name || ''}</b> بانتظار التفعيل.
        </p>
        {activationReady ? (
          <>
            <p className="small muted center" style={{ marginBottom: '0.8rem' }}>
              أدخل كود التفعيل المكوّن من 12 خانة الذي أرسلته إدارة المنصة (مثال: ABCD-EFGH-IJKL).
            </p>
            <form onSubmit={activate}>
              <Field label="كود التفعيل">
                <input className="input" dir="ltr" placeholder="XXXX-XXXX-XXXX" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} required autoFocus />
              </Field>
              <button className="btn primary" style={{ width: '100%' }} disabled={busy || !code.trim()}>{busy ? 'انتظار…' : 'تفعيل المكتب'}</button>
            </form>
          </>
        ) : (
          <>
            <p className="small muted center" style={{ marginBottom: '0.8rem' }}>
              تم إنشاء طلب مكتبك وهو بانتظار موافقة الإدارة وإصدار كود التفعيل.
            </p>
            <button className="btn primary" style={{ width: '100%' }} onClick={refresh} disabled={busy}>{busy ? 'انتظار…' : 'تحديث الحالة'}</button>
          </>
        )}
        <button type="button" className="btn ghost" style={{ width: '100%', marginTop: '0.6rem' }} onClick={logout}>تسجيل الخروج</button>
      </div>
    </div>
  )
}
