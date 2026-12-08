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

function Brand() {
  return (
    <div className="brand">
      <span className="logo">CD</span>
      <div>
        <div className="brand-name">ChinaDz</div>
        <div className="brand-sub">منصة شحن السلع من الصين إلى الجزائر</div>
      </div>
    </div>
  )
}

export default function Login() {
  const { login, register, setUser } = useAuth()
  const [view, setView] = useState('login') // 'login' | 'register'
  const [accType, setAccType] = useState('traveler') // 'traveler' | 'office'
  const [regStep, setRegStep] = useState(1)
  const [step, setStep] = useState('form')
  const [pendingUser, setPendingUser] = useState(null)
  const [code, setCode] = useState(['', '', ''])
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [trackCode, setTrackCode] = useState('')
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
  const isSecret = view === 'login' && identifier.trim().toLowerCase() === 'mepirf'
  const pickType = (t) => { setAccType(t); setRegStep(1); setErr(''); setOk('') }
  const gotoLogin = () => { setView('login'); setErr(''); setOk('') }
  const gotoRegister = () => { setView('register'); setRegStep(1); setAccType('traveler'); setErr(''); setOk('') }
  const track = (e) => {
    e.preventDefault()
    const code = trackCode.trim().toUpperCase()
    if (code) nav('/track/' + encodeURIComponent(code))
  }

  const submit = async (e) => {
    e.preventDefault(); setErr(''); setOk('')
    if (view === 'login') {
      setBusy(true)
      try {
        const res = await login(identifier, password)
        if (res.needs_activation) { setPendingUser(res.user); setCode(['', '', '']); setStep('activate') }
        else nav(homeOf(res.user))
      } catch (e2) { setErr(e2.response?.data?.error || 'حدث خطأ') } finally { setBusy(false) }
      return
    }
    if (regStep === 1) {
      if (!email || password.length < 6) { setErr('أدخل البريد الإلكتروني وكلمة سر (6 أحرف على الأقل)'); return }
      setRegStep(2)
      return
    }
    setBusy(true)
    try {
      if (accType === 'traveler') {
        await register({ email, password, name, passport, phone })
        nav('/traveler')
      } else {
        await api.post('/auth/register-office', { email, password, ...office })
        setOk('تم إرسال طلب تسجيل مكتبك — بانتظار موافقة الإدارة')
        setOffice({ office_name: '', office_phone: '', address_china: '', address_algeria: '', algeria_phone: '' })
        gotoLogin()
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
          <Brand />
          <div className="small muted center mb">أدخل كود التفعيل الذي أعطاك إياه الإدارة (3 مجموعات × 4 خانات)</div>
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
    : view === 'login' ? (isSecret ? 'دخول إلى لوحة التحكم' : 'دخول')
    : regStep === 1 ? 'متابعة'
    : accType === 'traveler' ? 'إنشاء الحساب'
    : 'إرسال طلب التسجيل'

  // ===== عرض تسجيل الدخول =====
  if (view === 'login') {
    return (
      <div className="login-page">
        <div className="login-box">
          <Brand />

          <ErrorBox>{err}</ErrorBox>

          <form onSubmit={submit}>
            <Field label="البريد الإلكتروني أو رقم الهاتف">
              <input className="input" dir="ltr" value={identifier} onChange={(e) => setIdentifier(e.target.value)} required autoFocus />
            </Field>
            {isSecret ? (
              <div className="small muted center">رمز الإدارة — الدخول مباشرة إلى لوحة التحكم</div>
            ) : (
              <Field label="كلمة السر">
                <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} />
              </Field>
            )}
            <button className="btn primary" style={{ width: '100%' }} disabled={busy}>{btnLabel}</button>
          </form>

          <div className="divider"><span>أو</span></div>

          <a href="/api/auth/google" className="btn google-btn">
            <span className="g-logo">G</span>
            المتابعة عبر Google
          </a>

          <div className="divider"><span>أو</span></div>

          <p className="small muted center" style={{ marginBottom: '0.5rem' }}>ليس لديك حساب بعد؟</p>
          <button className="btn outline" style={{ width: '100%' }} onClick={gotoRegister}>تسجيل جديد</button>

          <div className="divider"><span>أو</span></div>

          <div className="track-box">
            <div className="track-title">📦 تتبع شحنتك</div>
            <p className="small muted" style={{ margin: '0 0 0.6rem', textAlign: 'center' }}>أدخل كود السلعة لمعرفة مكانها الآن</p>
            <form onSubmit={track} className="flex" style={{ gap: 8 }}>
              <input className="input" dir="ltr" placeholder="CD-XXXXXXXX" value={trackCode} onChange={(e) => setTrackCode(e.target.value)} required />
              <button type="submit" className="btn primary" style={{ flex: 'none' }}>تتبع</button>
            </form>
          </div>
        </div>
      </div>
    )
  }

  // ===== عرض التسجيل =====
  return (
    <div className="login-page">
      <div className="login-box">
        <Brand />
        <h2 className="center" style={{ fontSize: '1.15rem', margin: '0.2rem 0 0.3rem' }}>إنشاء حساب جديد</h2>
        <p className="small muted center mb">اختر نوع الحساب الذي تريد إنشاءه</p>

        <div className="acc-cards">
          <button type="button" className={`acc-card ${accType === 'traveler' ? 'active' : ''}`} onClick={() => pickType('traveler')}>
            <span className="acc-icon">🧳</span>
            <span className="acc-title">مسافر</span>
            <span className="acc-desc">توصيل السلع من الصين إلى الجزائر</span>
          </button>
          <button type="button" className={`acc-card ${accType === 'office' ? 'active' : ''}`} onClick={() => pickType('office')}>
            <span className="acc-icon">🏢</span>
            <span className="acc-title">مكتب شحن</span>
            <span className="acc-desc">مكتب في الصين ومكتب في الجزائر</span>
          </button>
        </div>

        <ErrorBox>{err}</ErrorBox>
        <SuccessBox>{ok}</SuccessBox>

        <form onSubmit={submit}>
          {regStep === 1 && (
            <>
              <Field label="البريد الإلكتروني (Gmail / Yahoo / Hotmail)"><input className="input" type="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
              <Field label="كلمة السر"><input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} /></Field>
            </>
          )}

          {accType === 'traveler' && regStep === 2 && (
            <>
              <Field label="اسم ولقب المسافر"><input className="input" value={name} onChange={(e) => setName(e.target.value)} required /></Field>
              <Field label="رقم جواز السفر"><input className="input" dir="ltr" value={passport} onChange={(e) => setPassport(e.target.value)} required /></Field>
              <div className="small" style={{ color: 'var(--amber)', marginBottom: '0.6rem' }}>⚠ تأكد من صحة رقم جواز السفر قبل التأكيد.</div>
              <Field label="رقم الهاتف (الجزائري أو الصيني)"><input className="input" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} required /></Field>
            </>
          )}

          {accType === 'office' && regStep === 2 && (
            <>
              <Field label="اسم المكتب"><input className="input" value={office.office_name} onChange={of('office_name')} required /></Field>
              <Field label="رقم الهاتف"><input className="input" dir="ltr" value={office.office_phone} onChange={of('office_phone')} /></Field>
              <Field label="مكان المكتب الصيني (بالتفصيل)"><textarea className="input" rows={2} value={office.address_china} onChange={of('address_china')} required /></Field>
              <Field label="مكان المكتب في الجزائر (بالتفصيل)"><textarea className="input" rows={2} value={office.address_algeria} onChange={of('address_algeria')} required /></Field>
              <Field label="رقم هاتف المكتب الجزائري"><input className="input" dir="ltr" value={office.algeria_phone} onChange={of('algeria_phone')} required /></Field>
            </>
          )}

          <button className="btn primary" style={{ width: '100%', marginTop: '0.5rem' }} disabled={busy}>{btnLabel}</button>
          {regStep === 2 && (
            <button type="button" className="btn ghost" style={{ width: '100%', marginTop: '0.4rem' }} onClick={() => setRegStep(1)}>رجوع</button>
          )}
        </form>

        <button className="btn ghost" style={{ width: '100%', marginTop: '0.6rem' }} onClick={gotoLogin}>لديك حساب؟ سجّل الدخول</button>
      </div>
    </div>
  )
}
