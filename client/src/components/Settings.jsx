import { useEffect, useState } from 'react'
import api from '../api'
import { useAuth } from '../AuthContext'
import { ErrorBox, Field, Modal, SuccessBox, fmt } from './ui'
import { buildSummaryHtml, downloadFile } from '../report'

export default function Settings({ onClose }) {
  const { user, setUser, sub } = useAuth()
  const isOffice = user?.role === 'manager' || user?.role === 'staff'
  const canChina = ['china', 'all'].includes(user?.branch)
  const isChinaOffice = isOffice && canChina
  const isTraveler = user?.role === 'traveler'

  const [officeName, setOfficeName] = useState(user?.office?.name || '')
  const [oldPw, setOldPw] = useState('')
  const [newPw, setNewPw] = useState('')
  const [newPw2, setNewPw2] = useState('')
  const [oldPhone, setOldPhone] = useState('')
  const [newPhone, setNewPhone] = useState('')
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  const [renewMonths, setRenewMonths] = useState(3)
  const [renewBusy, setRenewBusy] = useState(false)
  const [prices, setPrices] = useState({ price_3m: 0, price_6m: 0, price_12m: 0 })

  useEffect(() => { api.get('/subscriptions/settings').then((r) => setPrices(r.data.settings || {})).catch(() => {}) }, [])

  const submitRenew = async () => {
    setErr(''); setOk(''); setRenewBusy(true)
    try {
      const r = await api.post('/subscriptions/renew', { months: renewMonths })
      setOk(r.data.message || 'تم إرسال طلب التجديد')
    } catch (e2) { setErr(e2.response?.data?.error || 'خطأ') } finally { setRenewBusy(false) }
  }

  const refreshMe = async () => {
    const me = await api.get('/auth/me')
    setUser(me.data.user)
    localStorage.setItem('chinadz_user', JSON.stringify(me.data.user))
  }

  const onLogo = (e) => {
    const f = e.target.files[0]
    if (!f) return
    const reader = new FileReader()
    reader.onload = async () => {
      setErr(''); setOk('')
      try {
        await api.put('/directory/office-logo', { logo: reader.result })
        await refreshMe()
        setOk('تم تحديث شعار المكتب ✓')
      } catch (e2) { setErr(e2.response?.data?.error || 'خطأ في رفع الشعار') }
    }
    reader.readAsDataURL(f)
  }

  const submit = async (e) => {
    e.preventDefault(); setErr(''); setOk('')
    try {
      if (isChinaOffice && officeName.trim() && officeName.trim() !== (user?.office?.name || '')) {
        await api.put('/directory/office-name', { name: officeName.trim() })
      }
      if (newPw) {
        if (!oldPw) return setErr('أدخل كلمة السر القديمة أولًا')
        if (newPw !== newPw2) return setErr('كلمتا السر الجديدتان غير متطابقتين')
        await api.post('/auth/change-password', { old_password: oldPw, new_password: newPw })
      }
      if (newPhone) {
        if (!oldPhone) return setErr('أدخل الرقم القديم أولًا')
        await api.post('/auth/change-phone', { old_phone: oldPhone, new_phone: newPhone })
      }
      await refreshMe()
      setOk('تم حفظ التغييرات ✓')
      setOldPw(''); setNewPw(''); setNewPw2(''); setOldPhone(''); setNewPhone('')
    } catch (e2) { setErr(e2.response?.data?.error || 'خطأ') }
  }

  const downloadSummary = async () => {
    setErr(''); setOk('')
    try {
      const [ships, clients, travelers, dz] = await Promise.all([
        api.get('/shipments'), api.get('/directory/clients'), api.get('/directory/travelers'), api.get('/directory/algeria-office')
      ])
      const html = buildSummaryHtml({
        officeName: user?.office?.name || 'ChinaDz',
        shipments: ships.data.shipments || [],
        clients: clients.data.clients || [],
        travelers: travelers.data.travelers || [],
        algeriaOffices: dz.data.offices || []
      })
      downloadFile(`ملخص-${new Date().toISOString().slice(0, 10)}.html`, html, 'text/html;charset=utf-8')
      setOk('تم تنزيل الملخص ✓')
    } catch (e2) { setErr(e2.response?.data?.error || 'خطأ في تنزيل الملخص') }
  }

  return (
    <Modal title="⚙️ الإعدادات" onClose={onClose} wide>
      <ErrorBox>{err}</ErrorBox>
      <SuccessBox>{ok}</SuccessBox>

      {(isChinaOffice || isTraveler) && (
        <form onSubmit={submit}>
          {isChinaOffice && (
            <>
              <h3>🏢 بيانات المكتب</h3>
              <div className="row">
                <Field label="اسم المكتب">
                  <input className="input" value={officeName} onChange={(e) => setOfficeName(e.target.value)} />
                </Field>
                <Field label="شعار المكتب">
                  <div className="flex">
                    <label className="btn" style={{ cursor: 'pointer' }}>
                      📷 {user?.office?.logo ? 'تغيير الشعار' : 'رفع شعار'}
                      <input type="file" accept="image/*" style={{ display: 'none' }} onChange={onLogo} />
                    </label>
                    {user?.office?.logo && <img src={user.office.logo} alt="" style={{ width: 44, height: 44, objectFit: 'contain', borderRadius: 8, border: '1px solid var(--border)', background: '#fff' }} />}
                  </div>
                </Field>
              </div>
            </>
          )}

          <h3 style={{ marginTop: isChinaOffice ? '1rem' : '0' }}>🔑 تغيير كلمة سر الدخول</h3>
          <Field label="كلمة السر القديمة (للتأكد أنك صاحب الحساب)">
            <input className="input" type="password" value={oldPw} onChange={(e) => setOldPw(e.target.value)} />
          </Field>
          <div className="row">
            <Field label="كلمة السر الجديدة">
              <input className="input" type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} />
            </Field>
            <Field label="إعادة كتابة كلمة السر الجديدة">
              <input className="input" type="password" value={newPw2} onChange={(e) => setNewPw2(e.target.value)} />
            </Field>
          </div>

          <h3 style={{ marginTop: '0.8rem' }}>📱 تغيير رقم الهاتف</h3>
          <div className="row">
            <Field label="الرقم القديم (الصيني أو الجزائري)">
              <input className="input" dir="ltr" value={oldPhone} onChange={(e) => setOldPhone(e.target.value)} />
            </Field>
            <Field label="الرقم الجديد">
              <input className="input" dir="ltr" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} />
            </Field>
          </div>
          <div className="small muted mb">أرقامك الحالية: <b dir="ltr">{user?.phone_china || '—'}</b> (الصين) • <b dir="ltr">{user?.phone_algeria || user?.phone || '—'}</b> (الجزائر)</div>
          <div className="small muted mb">اترك الحقول الفارغة كما هي — لن يتغيّر شيء غير ما تملؤه.</div>
          <button className="btn primary">✅ تأكيد التغييرات</button>
        </form>
      )}

      {isChinaOffice && (
        <div className="detail-box mt">
          <h3 className="detail-title">🔄 تجديد الاشتراك</h3>
          {sub?.subscription && (
            <div className="small muted mb">
              اشتراكك الحالي: <b>{sub.subscription.plan_label || (sub.subscription.plan_months + ' شهر')}</b> — ينتهي <b dir="ltr">{sub.subscription.end_date ? new Date(sub.subscription.end_date).toLocaleDateString() : '—'}</b>
            </div>
          )}
          {(() => {
            const monthly = (Number(prices.price_3m) || 0) / 3
            const plans = [
              { m: 3, label: '3 أشهر', price: Number(prices.price_3m) || 0, special: false },
              { m: 6, label: '6 أشهر', price: Number(prices.price_6m) || 0, special: false },
              { m: 12, label: 'سنة كاملة', price: Number(prices.price_12m) || 0, special: true }
            ]
            return (
              <div className="plan-grid">
                {plans.map((p) => {
                  const full = monthly * p.m
                  const discount = full > 0 && p.price < full ? Math.round((1 - p.price / full) * 100) : 0
                  return (
                    <div key={p.m} className={`plan-card ${renewMonths === p.m ? 'selected' : ''}`} onClick={() => setRenewMonths(p.m)}>
                      <div className="plan-name">{p.label}</div>
                      {p.special && <span className="plan-special">🎁 عرض خاص</span>}
                      <div className="plan-price">{p.price > 0 ? fmt(p.price) : '—'} <small>دج</small></div>
                      {discount > 0 && <div className="plan-discount">خصم {discount}%</div>}
                    </div>
                  )
                })}
              </div>
            )
          })()}
          <button className="btn primary mt" onClick={submitRenew} disabled={renewBusy}>{renewBusy ? 'انتظار…' : 'طلب التجديد'}</button>
          <div className="small muted mt">عند التجديد قبل انتهاء اشتراكك، تُضاف المدة الجديدة بعد نهاية الحالية (لا تخسر الأيام المتبقية). بعد إرسال الطلب، سيفعّله المدير بعد استلام الدفع.</div>
        </div>
      )}

      {isChinaOffice && (
        <div className="detail-box mt">
          <h3 className="detail-title">⬇ طباعة الملخص</h3>
          <div className="small muted mb">ملخص شامل لكل المعاملات (قابل للطباعة / حفظ PDF).</div>
          <button className="btn" onClick={downloadSummary}>⬇ تحميل الملخص</button>
        </div>
      )}

      <div className="detail-box mt">
        <h3 className="detail-title">📞 الدعم والمساعدة</h3>
        <div className="detail-row"><span className="k">الهاتف</span><b dir="ltr">0779204589</b></div>
        <div className="detail-row"><span className="k">البريد الإلكتروني</span><b dir="ltr">mepirf@gmail.com</b></div>
        <div className="small muted mt">لأي استفسار أو مساعدة أو طلب تفعيل جديد.</div>
      </div>

      <div className="modal-actions">
        <button className="btn primary" onClick={onClose}>إغلاق</button>
      </div>
    </Modal>
  )
}
