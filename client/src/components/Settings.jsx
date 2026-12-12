import { useState } from 'react'
import api from '../api'
import { useAuth } from '../AuthContext'
import { ErrorBox, Field, Modal, SuccessBox } from './ui'
import { buildSummaryHtml, downloadFile } from '../report'

export default function Settings({ onClose }) {
  const { user, setUser } = useAuth()
  const [officeName, setOfficeName] = useState(user?.office?.name || '')
  const [oldPw, setOldPw] = useState('')
  const [newPw, setNewPw] = useState('')
  const [newPw2, setNewPw2] = useState('')
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')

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
      if (officeName.trim() && officeName.trim() !== (user?.office?.name || '')) {
        await api.put('/directory/office-name', { name: officeName.trim() })
      }
      if (newPw) {
        if (!oldPw) return setErr('أدخل كلمة السر القديمة أولًا')
        if (newPw !== newPw2) return setErr('كلمتا السر الجديدتان غير متطابقتين')
        await api.post('/auth/change-password', { old_password: oldPw, new_password: newPw })
      }
      await refreshMe()
      setOk('تم حفظ التغييرات ✓')
      setOldPw(''); setNewPw(''); setNewPw2('')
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

  const isOffice = user?.role === 'manager' || user?.role === 'staff'

  return (
    <Modal title="⚙️ الإعدادات" onClose={onClose} wide>
      <ErrorBox>{err}</ErrorBox>
      <SuccessBox>{ok}</SuccessBox>

      {isOffice && (
        <form onSubmit={submit}>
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

          <h3 style={{ marginTop: '1rem' }}>🔑 تغيير كلمة سر الدخول</h3>
          <Field label="كلمة السر القديمة (للتأكد أنك صاحب المكتب)">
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
          <div className="small muted mb">إن تركت حقول كلمة السر فارغة، تبقى كلمة السر الحالية كما هي.</div>
          <button className="btn primary">✅ تأكيد التغييرات</button>
        </form>
      )}

      {isOffice && (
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
