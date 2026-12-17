import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import api from '../api'
import { useAuth } from '../AuthContext'
import { ErrorBox, Field, SuccessBox, EyeIcon } from '../components/ui'
import WilayaCommune from '../components/WilayaCommune'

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

function decodeJwt(token) {
  try {
    const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const json = decodeURIComponent(atob(base64).split('').map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2)).join(''))
    return JSON.parse(json)
  } catch { return null }
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

export default function Login() {
  const { login, register, setUser } = useAuth()
  const [view, setView] = useState('login')
  const [accType, setAccType] = useState('traveler')
  const [regStep, setRegStep] = useState(1)
  const [step, setStep] = useState('form')
  const [pendingUser, setPendingUser] = useState(null)
  const [code, setCode] = useState(['', '', ''])
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [totpCode, setTotpCode] = useState('')
  const [adminMode, setAdminMode] = useState(false)
  const [trackCode, setTrackCode] = useState('')
  const [googleReg, setGoogleReg] = useState('')
  const [googleEmail, setGoogleEmail] = useState('')
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [name, setName] = useState('')
  const [phoneChina, setPhoneChina] = useState('')
  const [phoneAlgeria, setPhoneAlgeria] = useState('')
  const [passport, setPassport] = useState('')
  const [wilaya, setWilaya] = useState('')
  const [commune, setCommune] = useState('')
  const [neighborhood, setNeighborhood] = useState('')
  const [officeName, setOfficeName] = useState('')
  const [logo, setLogo] = useState(null)
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  const [busy, setBusy] = useState(false)
  const nav = useNavigate()

  const homeOf = (u) => u.role === 'admin' ? '/admin' : u.role === 'traveler' ? '/traveler' : (u.branch === 'algeria' ? '/algeria' : '/china')
  // يظهر حقل رمز التحقق فقط عند تفعيل وضع «دخول لوحة التحكم» صراحةً
  const showAdminCode = adminMode
  const pickType = (t) => { setAccType(t); setRegStep(1); setErr(''); setOk('') }
  const gotoLogin = () => { setView('login'); setGoogleReg(''); setGoogleEmail(''); setErr(''); setOk('') }
  const gotoRegister = () => { setView('register'); setRegStep(1); setAccType('traveler'); setGoogleReg(''); setGoogleEmail(''); setErr(''); setOk('') }
  const track = (e) => {
    e.preventDefault()
    const c = trackCode.trim().toUpperCase()
    if (c) nav('/track/' + encodeURIComponent(c))
  }
  const onLogo = (e) => {
    const f = e.target.files[0]
    if (!f) return
    const r = new FileReader()
    r.onload = () => setLogo(r.result)
    r.readAsDataURL(f)
  }

  // التقاط عودة Google للتسجيل
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const reg = params.get('google_reg')
    if (reg) {
      const claims = decodeJwt(reg)
      window.history.replaceState({}, '', window.location.pathname)
      if (claims) {
        setView('register')
        setAccType(claims.type === 'office' ? 'office' : 'traveler')
        setGoogleReg(reg)
        setGoogleEmail(claims.email || '')
        setName((n) => n || claims.name || '')
        setRegStep(2)
      }
    }
  }, [])

  const submitLogin = async (e) => {
    e.preventDefault(); setErr(''); setOk(''); setBusy(true)
    try {
      const res = await login(identifier, password, totpCode)
      if (res.needs_activation) { setPendingUser(res.user); setCode(['', '', '']); setStep('activate') }
      else nav(homeOf(res.user))
    } catch (e2) { setErr(e2.response?.data?.error || 'حدث خطأ') } finally { setBusy(false) }
  }

  const submitReg = async (e) => {
    e.preventDefault(); setErr(''); setOk('')
    if (!googleReg) { setErr('يجب التسجيل عبر Gmail أولًا'); return }
    const cz = phoneChina.replace(/[\s-]/g, '')
    const dz = phoneAlgeria.replace(/[\s-]/g, '')
    if (!/^(?:\+86|0086)?1[3-9]\d{9}$/.test(cz)) { setErr('رقم الهاتف الصيني غير صحيح (مثال: 13812345678)'); return }
    if (!/^(?:\+213|00213|0)?[5-7]\d{8}$/.test(dz)) { setErr('رقم الهاتف الجزائري غير صحيح (مثال: 0551234567)'); return }
    setBusy(true)
    try {
      const payload = { google_token: googleReg, type: accType, name, phone_china: phoneChina, phone_algeria: phoneAlgeria, wilaya, commune, neighborhood, office_name: officeName, passport, logo }
      const r = await api.post('/auth/register-google', payload)
      if (r.data.token) {
        localStorage.setItem('chinadz_token', r.data.token)
        localStorage.setItem('chinadz_user', JSON.stringify(r.data.user))
        setUser(r.data.user)
        nav('/traveler')
      } else {
        setOk(r.data.message || 'تم إنشاء حساب مكتبك — بانتظار موافقة الإدارة')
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

  const googleRegisterUrl = `/api/auth/google?mode=register&type=${accType}`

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
    : view === 'login' ? (showAdminCode ? 'دخول إلى لوحة التحكم' : 'دخول')
    : (!googleReg && regStep === 1) ? 'متابعة'
    : accType === 'traveler' ? 'إنشاء الحساب'
    : 'إرسال طلب التسجيل'

  // ===== تسجيل الدخول =====
  if (view === 'login') {
    return (
      <div className="login-page">
        <div className="login-box">
          <Brand />
          <ErrorBox>{err}</ErrorBox>
          <form onSubmit={submitLogin}>
            {adminMode ? (
              <Field label="رمز الدخول للإدارة">
                <input className="input" dir="ltr" value={identifier} onChange={(e) => setIdentifier(e.target.value)} required autoFocus />
              </Field>
            ) : (
              <>
                <Field label="البريد الإلكتروني أو رقم الهاتف">
                  <input className="input" dir="ltr" value={identifier} onChange={(e) => setIdentifier(e.target.value)} required autoFocus />
                </Field>
                <Field label="كلمة السر">
                  <div className="pass-wrap">
                    <input className="input" type={showPw ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} />
                    <button type="button" className="eye-btn" onClick={() => setShowPw((v) => !v)} title={showPw ? 'إخفاء' : 'إظهار'}><EyeIcon closed={!showPw} /></button>
                  </div>
                </Field>
              </>
            )}
            {adminMode && (
              <Field label="رمز التحقق (6 أرقام)">
                <input className="input" dir="ltr" inputMode="numeric" maxLength={6} placeholder="000000" value={totpCode} onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))} style={{ letterSpacing: 4, textAlign: 'center' }} />
              </Field>
            )}
            <button className="btn primary" style={{ width: '100%' }} disabled={busy}>{btnLabel}</button>
          </form>

          <button type="button" className="btn ghost sm" style={{ width: '100%', marginTop: '0.6rem' }} onClick={() => { setAdminMode((v) => !v); setIdentifier(''); setPassword(''); setTotpCode(''); setErr('') }}>
            {adminMode ? '↩ الدخول العادي (مكتب / مسافر)' : '🔐 دخول لوحة التحكم (الإدارة)'}
          </button>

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

          <div className="small muted center" style={{ marginTop: '1.1rem', lineHeight: 1.9 }}>
            📞 <b dir="ltr">0779204589</b> &nbsp;•&nbsp; ✉️ <b dir="ltr">mepirf@gmail.com</b><br />
            لأي استفسار أو مساعدة أو طلب تفعيل جديد
          </div>
        </div>
      </div>
    )
  }

  // ===== التسجيل =====
  const isTraveler = accType === 'traveler'
  return (
    <div className="login-page">
      <div className="login-box" style={{ maxWidth: 520 }}>
        <Brand />
        <h2 className="center" style={{ fontSize: '1.15rem', margin: '0.2rem 0 0.3rem' }}>إنشاء حساب جديد</h2>

        <div className="acc-cards">
          <button type="button" className={`acc-card ${isTraveler ? 'active' : ''}`} onClick={() => pickType('traveler')}>
            <span className="acc-icon">🧳</span>
            <span className="acc-title">مسافر</span>
            <span className="acc-desc">توصيل السلع من الصين إلى الجزائر</span>
          </button>
          <button type="button" className={`acc-card ${!isTraveler ? 'active' : ''}`} onClick={() => pickType('office')}>
            <span className="acc-icon">🏢</span>
            <span className="acc-title">مكتب شحن</span>
            <span className="acc-desc">مكتب في الصين ومكتب في الجزائر</span>
          </button>
        </div>

        <ErrorBox>{err}</ErrorBox>
        <SuccessBox>{ok}</SuccessBox>

        {/* تسجيل Google فقط */}
        {!googleReg ? (
          <a href={googleRegisterUrl} className="btn google-btn" style={{ width: '100%' }}>
            <span className="g-logo">G</span>
            التسجيل عبر Gmail
          </a>
        ) : (
          <div className="small muted center mb">
            تم التحقق من Gmail: <b dir="ltr">{googleEmail}</b>
          </div>
        )}

        {/* البيانات بعد التحقق من Google */}
        {googleReg && (
          <form onSubmit={submitReg}>
            <Field label="الاسم واللقب"><input className="input" value={name} onChange={(e) => setName(e.target.value)} required /></Field>

            {!isTraveler && (
              <>
                <Field label="اسم المكتب"><input className="input" value={officeName} onChange={(e) => setOfficeName(e.target.value)} required /></Field>
                <Field label="شعار المكتب (صورة)">
                  <input type="file" accept="image/*" className="input" onChange={onLogo} />
                  {logo && <img src={logo} alt="الشعار" style={{ maxWidth: 90, borderRadius: 8, marginTop: 6 }} />}
                </Field>
              </>
            )}

            <div className="row">
              <Field label="رقم الهاتف الصيني (مثال: 13812345678)">
                <input className="input" dir="ltr" value={phoneChina} onChange={(e) => setPhoneChina(e.target.value)} required />
                {phoneChina && !/^(?:\+86|0086)?1[3-9]\d{9}$/.test(phoneChina.replace(/[\s-]/g, '')) && <div className="small" style={{ color: 'var(--red)' }}>رقم صيني غير صحيح</div>}
              </Field>
              <Field label="رقم الهاتف الجزائري (مثال: 0551234567)">
                <input className="input" dir="ltr" value={phoneAlgeria} onChange={(e) => setPhoneAlgeria(e.target.value)} required />
                {phoneAlgeria && !/^(?:\+213|00213|0)?[5-7]\d{8}$/.test(phoneAlgeria.replace(/[\s-]/g, '')) && <div className="small" style={{ color: 'var(--red)' }}>رقم جزائري غير صحيح</div>}
              </Field>
            </div>

            {isTraveler && (
              <Field label="رقم جواز السفر"><input className="input" dir="ltr" value={passport} onChange={(e) => setPassport(e.target.value)} required /></Field>
            )}

            <WilayaCommune wilaya={wilaya} commune={commune} onWilaya={(v) => { setWilaya(v); setCommune('') }} onCommune={setCommune} />
            {isTraveler && (
              <Field label="الحي"><input className="input" value={neighborhood} onChange={(e) => setNeighborhood(e.target.value)} /></Field>
            )}

            <button className="btn primary" style={{ width: '100%', marginTop: '0.5rem' }} disabled={busy}>{btnLabel}</button>
          </form>
        )}

        <button className="btn ghost" style={{ width: '100%', marginTop: '0.6rem' }} onClick={gotoLogin}>لديك حساب؟ سجّل الدخول</button>
      </div>
    </div>
  )
}
