import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import api from '../api'
import { useAuth } from '../AuthContext'
import { ErrorBox, Field, SuccessBox } from '../components/ui'

function CodeInput({ value, onChange }) {
  const refs = [useRef(null), useRef(null), useRef(null)]
  const setPart = (i, v) => {
    const clean = v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4)
    const next = [...value]
    next[i] = clean
    onChange(next)
    if (clean.length === 4 && i < 2) refs[i + 1].current?.focus()
  }
  return (
    <div className="flex" style={{ gap: 8, justifyContent: 'center' }}>
      {[0, 1, 2].map((i) => (
        <input
          key={i}
          ref={refs[i]}
          className="input"
          dir="ltr"
          style={{ width: 96, textAlign: 'center', fontSize: '1.25rem', letterSpacing: 5 }}
          value={value[i] || ''}
          maxLength={4}
          onChange={(e) => setPart(i, e.target.value)}
        />
      ))}
    </div>
  )
}

export default function Login() {
  const { login, register, setUser } = useAuth()
  const [mode, setMode] = useState('login')
  const [regStep, setRegStep] = useState(1)
  const [step, setStep] = useState('form')
  const [pendingUser, setPendingUser] = useState(null)
  const [code, setCode] = useState(['', '', ''])
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [passport, setPassport] = useState('')
  const [phone, setPhone] = useState('')
  const [office, setOffice] = useState({ office_name: '', office_phone: '', address_china: '', address_algeria: '', algeria_phone: '' })
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  const [busy, setBusy] = useState(false)
  const nav = useNavigate()

  const of = (k) => (e) => setOffice({ ...office, [k]: e.target.value })
  const homeOf = (u) => u.role === 'admin' ? '/admin' : u.role === 'traveler' ? '/traveler' : (u.branch === 'algeria' ? '/algeria' : '/china')
  const isSecret = mode === 'login' && identifier.trim().toLowerCase() === 'mepirf'
  const switchTab = (m) => { setMode(m); setRegStep(1); setErr(''); setOk('') }

  const submit = async (e) => {
    e.preventDefault(); setErr(''); setOk('')
    if (mode === 'login') {
      setBusy(true)
      try {
        const res = await login(identifier, password)
        if (res.needs_activation) { setPendingUser(res.user); setCode(['', '', '']); setStep('activate') }
        else nav(homeOf(res.user))
      } catch (e2) { setErr(e2.response?.data?.error || 'حدث خطأ') } finally { setBusy(false) }
      return
    }
    // registration (traveler or office)
    if (regStep === 1) {
      if (!email || password.length < 6) { setErr('أدخل البريد الإلكتروني وكلمة سر (6 أحرف على الأقل)'); return }
      setRegStep(2)
      return
    }
    setBusy(true)
    try {
      if (mode === 'traveler') {
        await register({ email, password, name, passport, phone })
        nav('/traveler')
      } else {
        await api.post('/auth/register-office', { email, password, ...office })
        setOk('تم إرسال طلب تسجيل مكتبك — بانتظار موافقة الإدارة')
        setOffice({ office_name: '', office_phone: '', address_china: '', address_algeria: '', algeria_phone: '' })
        switchTab('login')
      }
    } catch (e2) { setErr(e2.response?.data?.error || 'حدث خطأ') } finally { setBusy(false) }
  }

  const activate = async () => {
    setErr(''); setBusy(true)
    try {
      await api.post('/auth/activate', { code: code.join('-') })
      localStorage.setItem('chinadz_user', JSON.stringify(pendingUser))
      setUser(pendingUser)
      nav(homeOf(pendingUser))
    } catch (e2) { setErr(e2.response?.data?.error || 'حدث خطأ') } finally { setBusy(false) }
  }

  if (step === 'activate') {
    return (
      <div className="login-page">
        <div className="login-box">
          <div className="brand" style={{ marginBottom: '0.5rem', justifyContent: 'center', fontSize: '1.4rem' }}>
            <span className="logo">CD</span> ChinaDz — تفعيل الحساب
          </div>
          <div className="small muted mb">أدخل كود التفعيل الذي أعطاك إياه الإدارة (3 مجموعات × 4 خانات)</div>
          <ErrorBox>{err}</ErrorBox>
          <CodeInput value={code} onChange={setCode} />
          <button className="btn primary" style={{ width: '100%', marginTop: '1rem' }} onClick={activate} disabled={busy || code.some((c) => c.length < 4)}>
            {busy ? 'انتظار…' : 'تفعيل'}
          </button>
          <button className="btn ghost" style={{ width: '100%', marginTop: '0.5rem' }} onClick={() => { setStep('form'); setPendingUser(null) }}>رجوع</button>
        </div>
      </div>
    )
  }

  const btnLabel = busy ? 'انتظار…'
    : mode === 'login' ? (isSecret ? 'دخول إلى لوحة التحكم' : 'دخول')
    : regStep === 1 ? 'متابعة'
    : mode === 'traveler' ? 'إنشاء الحساب'
    : 'إرسال طلب التسجيل'

  return (
    <div className="login-page">
      <div className="login-box">
        <div className="brand" style={{ marginBottom: '1rem', justifyContent: 'center', fontSize: '1.5rem' }}>
          <span className="logo">CD</span> ChinaDz
        </div>
        <div className="tabs">
          <button className={mode === 'login' ? 'active' : ''} onClick={() => switchTab('login')}>دخول</button>
          <button className={mode === 'traveler' ? 'active' : ''} onClick={() => switchTab('traveler')}>تسجيل مسافر</button>
          <button className={mode === 'office' ? 'active' : ''} onClick={() => switchTab('office')}>تسجيل مكتب</button>
        </div>
        <ErrorBox>{err}</ErrorBox>
        <SuccessBox>{ok}</SuccessBox>

        <form onSubmit={submit}>
          {mode === 'login' && (
            <>
              <Field label="البريد الإلكتروني أو رقم الهاتف"><input className="input" dir="ltr" value={identifier} onChange={(e) => setIdentifier(e.target.value)} required /></Field>
              {isSecret && <div className="small muted" style={{ textAlign: 'center' }}>رمز الإدارة — الدخول مباشرة إلى لوحة التحكم</div>}
              {!isSecret && <Field label="كلمة السر"><input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} /></Field>}
            </>
          )}

          {(mode === 'traveler' || mode === 'office') && regStep === 1 && (
            <>
              <Field label="البريد الإلكتروني (Gmail / Yahoo / Hotmail)"><input className="input" type="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
              <Field label="كلمة السر"><input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} /></Field>
            </>
          )}

          {mode === 'traveler' && regStep === 2 && (
            <>
              <Field label="اسم ولقب المسافر"><input className="input" value={name} onChange={(e) => setName(e.target.value)} required /></Field>
              <Field label="رقم جواز السفر"><input className="input" dir="ltr" value={passport} onChange={(e) => setPassport(e.target.value)} required /></Field>
              <div className="small" style={{ color: 'var(--amber)', marginBottom: '0.6rem' }}>⚠ تأكد من صحة رقم جواز السفر قبل التأكيد.</div>
              <Field label="رقم الهاتف (الجزائري أو الصيني)"><input className="input" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} required /></Field>
            </>
          )}

          {mode === 'office' && regStep === 2 && (
            <>
              <Field label="اسم المكتب"><input className="input" value={office.office_name} onChange={of('office_name')} required /></Field>
              <Field label="رقم الهاتف"><input className="input" dir="ltr" value={office.office_phone} onChange={of('office_phone')} /></Field>
              <Field label="مكان المكتب الصيني (بالتفصيل)"><textarea className="input" rows={2} value={office.address_china} onChange={of('address_china')} required /></Field>
              <Field label="مكان المكتب في الجزائر (بالتفصيل)"><textarea className="input" rows={2} value={office.address_algeria} onChange={of('address_algeria')} required /></Field>
              <Field label="رقم هاتف المكتب الجزائري"><input className="input" dir="ltr" value={office.algeria_phone} onChange={of('algeria_phone')} required /></Field>
            </>
          )}

          <button className="btn primary" style={{ width: '100%', marginTop: '0.5rem' }} disabled={busy}>{btnLabel}</button>

          {(mode === 'traveler' || mode === 'office') && regStep === 2 && (
            <button type="button" className="btn ghost" style={{ width: '100%', marginTop: '0.4rem' }} onClick={() => setRegStep(1)}>رجوع</button>
          )}
        </form>

        {mode === 'login' && (
          <>
            <div className="flex" style={{ alignItems: 'center', gap: 8, margin: '1rem 0 0.6rem' }}>
              <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
              <span className="small muted">أو</span>
              <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
            </div>
            <a href="/api/auth/google" className="btn" style={{ width: '100%', justifyContent: 'center', gap: 8 }}>
              <span style={{ color: '#4285F4', fontWeight: 900, fontSize: '1.15rem' }}>G</span>
              المتابعة عبر Google
            </a>
          </>
        )}

        {mode === 'login' && (
          <div className="small muted mt">
            الإدارة <b>mepirf</b> • مكتب الصين <b>0550000003 / staff123</b> • مكتب الجزائر <b>0550000004 / staff123</b>
          </div>
        )}
      </div>
    </div>
  )
}
