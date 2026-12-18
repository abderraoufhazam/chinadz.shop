import { useEffect, useRef, useState } from 'react'
import api from '../api'
import { useAuth } from '../AuthContext'
import { Card, ErrorBox, Field, SuccessBox, imgSrc } from '../components/ui'

const DEFAULT_PRIMARY = '#1d4ed8'
const DEFAULT_SECONDARY = '#60a5fa'
const ALLOWED = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif']

const isHex = (v) => /^#[0-9a-fA-F]{6}$/.test(v || '')

function validateFile(file) {
  if (!file) return 'لم يتم اختيار ملف'
  if (!ALLOWED.includes(file.type)) return 'صيغة الملف غير مدعومة — يُسمح فقط بصور PNG أو JPG أو WebP أو GIF'
  if (file.size > 8 * 1024 * 1024) return 'حجم الصورة كبير جدًا (الحد 8 م.ب)'
  return ''
}

// ضغط الصورة وتصغيرها عبر canvas قبل الإرسال
function compressImage(file, maxDim, quality) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      try {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height))
        const w = Math.max(1, Math.round(img.width * scale))
        const h = Math.max(1, Math.round(img.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        ctx.drawImage(img, 0, 0, w, h)
        let out = canvas.toDataURL('image/webp', quality)
        if (!out.startsWith('data:image/webp')) out = canvas.toDataURL('image/jpeg', quality)
        URL.revokeObjectURL(url)
        resolve(out)
      } catch (e) { URL.revokeObjectURL(url); reject(e) }
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad image')) }
    img.src = url
  })
}

export default function Branding() {
  const { user, setUser } = useAuth()
  const isOffice = user?.role === 'manager' || user?.role === 'staff'
  const canEdit = user?.role === 'manager' && user?.branch !== 'algeria'
  const [f, setF] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  const [orig, setOrig] = useState(null)
  const logoRef = useRef(null)
  const coverRef = useRef(null)

  useEffect(() => {
    if (!isOffice) { setLoading(false); return }
    api.get('/branding').then((r) => {
      const b = r.data.branding || {}
      const init = {
        name: b.name || user?.office?.name || '',
        phone: b.phone || '',
        primary: b.primary || '',
        secondary: b.secondary || '',
        whatsapp: b.whatsapp || '',
        address: b.address || '',
        welcome: b.welcome || '',
        show_contact: !!b.show_contact,
        logo: b.logo || '',
        cover: b.cover || ''
      }
      setF(init); setOrig(init)
    }).catch((e) => setErr(e.response?.data?.error || 'تعذر تحميل الإعدادات')).finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!isOffice) return <div className="muted" style={{ padding: '2rem', textAlign: 'center' }}>هذه الصفحة خاصة بمدير المكتب أو الموظف.</div>
  if (loading || !f) return <div className="muted" style={{ padding: '2rem', textAlign: 'center' }}>جاري تحميل إعدادات الهوية…</div>

  const set = (k, v) => { setF((x) => ({ ...x, [k]: v })); setOk('') }
  const primary = isHex(f.primary) ? f.primary : DEFAULT_PRIMARY
  const secondary = isHex(f.secondary) ? f.secondary : DEFAULT_SECONDARY
  const grad = `linear-gradient(135deg, ${primary}, ${secondary})`

  const pickImage = async (file, kind) => {
    if (!canEdit) return setErr('التعديل متاح لمدير المكتب الصيني فقط')
    setErr(''); setOk('')
    const bad = validateFile(file)
    if (bad) return setErr(bad)
    try {
      const dataUrl = await compressImage(file, kind === 'logo' ? 512 : 1600, kind === 'logo' ? 0.9 : 0.82)
      set(kind, dataUrl)
      setOk(kind === 'logo' ? 'تم تجهيز الشعار — اضغط «حفظ التغييرات» لتأكيده' : 'تم تجهيز صورة الغلاف — اضغط «حفظ التغييرات» لتأكيدها')
    } catch { setErr('تعذر معالجة الصورة — جرّب صورة أخرى') }
  }

  const save = async () => {
    if (!canEdit) return setErr('التعديل متاح لمدير المكتب الصيني فقط')
    setErr(''); setOk(''); setBusy(true)
    try {
      if (!String(f.name || '').trim()) throw new Error('اسم المكتب التجاري مطلوب')
      const r = await api.put('/branding', {
        name: f.name, phone: f.phone, primary: f.primary, secondary: f.secondary,
        whatsapp: f.whatsapp, address: f.address, welcome: f.welcome, show_contact: !!f.show_contact,
        logo: f.logo,
        cover: f.cover === null ? null : f.cover
      })
      const b = r.data.branding
      const next = {
        name: b.name, phone: b.phone, primary: b.primary, secondary: b.secondary,
        whatsapp: b.whatsapp, address: b.address, welcome: b.welcome, show_contact: !!b.show_contact,
        logo: b.logo || '', cover: b.cover || ''
      }
      setF(next); setOrig(next)
      setOk('تم حفظ الهوية التجارية ✓')
      // تحديث بيانات المستخدم في الواجهة (الاسم/الشعار/الألوان)
      try {
        const me = await api.get('/auth/me')
        setUser(me.data.user)
        localStorage.setItem('chinadz_user', JSON.stringify(me.data.user))
      } catch {}
    } catch (e) {
      setErr(e.response?.data?.error || e.message || 'تعذر الحفظ')
    } finally { setBusy(false) }
  }

  return (
    <div>
      <div className="page-head">
        <h2>🎨 الهوية التجارية</h2>
        <div className="small muted">تظهر لزبائنك في صفحة التتبع والفواتير</div>
      </div>
      <ErrorBox>{err}</ErrorBox>
      <SuccessBox>{ok}</SuccessBox>
      {!canEdit && (
        <div className="br-readonly-note">👁 وضع القراءة فقط — تعديل الهوية التجارية متاح لمدير المكتب الصيني فقط.</div>
      )}

      <div className="branding-layout">
        <div className="branding-form">
          <Card>
            <h3 className="br-card-title">🏢 معلومات المكتب</h3>
            <Field label="اسم المكتب التجاري">
              <input className="input" value={f.name} maxLength={80} disabled={!canEdit} onChange={(e) => set('name', e.target.value)} placeholder="مثال: مكتب النور للشحن" />
            </Field>

            <div className="br-upload-row">
              <div>
                <div className="br-upload-label">شعار المكتب</div>
                <div className="br-upload-preview">
                  {f.logo ? <img src={imgSrc(f.logo)} alt="الشعار" className="br-logo-img" /> : <span className="br-logo-empty">CD</span>}
                </div>
              </div>
              <div className="br-upload-actions">
                {canEdit && <button type="button" className="btn sm" onClick={() => logoRef.current?.click()}>📷 {f.logo ? 'تغيير الشعار' : 'رفع شعار'}</button>}
                {canEdit && <input ref={logoRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" style={{ display: 'none' }} onChange={(e) => { const file = e.target.files[0]; if (file) pickImage(file, 'logo'); e.target.value = '' }} />}
                {canEdit && f.logo && <button type="button" className="btn sm danger" onClick={() => set('logo', null)}>إزالة الشعار</button>}
                <div className="small muted">PNG/JPG/WebP/GIF — يُضغط تلقائيًا. لا يُحذف الشعار القديم إلا بعد نجاح حفظ الجديد.</div>
              </div>
            </div>

            <div className="br-upload-row">
              <div>
                <div className="br-upload-label">صورة الغلاف (اختيارية)</div>
                <div className="br-upload-preview br-cover-thumb">
                  {f.cover ? <img src={imgSrc(f.cover)} alt="الغلاف" className="br-cover-img" /> : <span className="small muted">لا غلاف</span>}
                </div>
              </div>
              <div className="br-upload-actions">
                {canEdit && <button type="button" className="btn sm" onClick={() => coverRef.current?.click()}>🖼 {f.cover ? 'تغيير الغلاف' : 'رفع غلاف'}</button>}
                {canEdit && <input ref={coverRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" style={{ display: 'none' }} onChange={(e) => { const file = e.target.files[0]; if (file) pickImage(file, 'cover'); e.target.value = '' }} />}
                {canEdit && f.cover && <button type="button" className="btn sm danger" onClick={() => set('cover', null)}>إزالة الغلاف</button>}
                <div className="small muted">PNG/JPG/WebP/GIF — يُضغط تلقائيًا. لا يُحذف الغلاف القديم إلا بعد نجاح حفظ الجديد.</div>
              </div>
            </div>
          </Card>

          <Card style={{ marginTop: '0.8rem' }}>
            <h3 className="br-card-title">🎨 الألوان</h3>
            <div className="row">
              <Field label="اللون الأساسي">
                <div className="br-color-row">
                  <input type="color" value={isHex(f.primary) ? f.primary : DEFAULT_PRIMARY} disabled={!canEdit} onChange={(e) => set('primary', e.target.value)} className="br-color-input" />
                  <input className="input" dir="ltr" value={f.primary} maxLength={7} disabled={!canEdit} placeholder="#2563eb" onChange={(e) => set('primary', e.target.value)} />
                  {canEdit && f.primary && <button type="button" className="btn sm ghost" onClick={() => set('primary', '')}>افتراضي</button>}
                </div>
              </Field>
              <Field label="اللون الثانوي">
                <div className="br-color-row">
                  <input type="color" value={isHex(f.secondary) ? f.secondary : DEFAULT_SECONDARY} disabled={!canEdit} onChange={(e) => set('secondary', e.target.value)} className="br-color-input" />
                  <input className="input" dir="ltr" value={f.secondary} maxLength={7} disabled={!canEdit} placeholder="#60a5fa" onChange={(e) => set('secondary', e.target.value)} />
                  {canEdit && f.secondary && <button type="button" className="btn sm ghost" onClick={() => set('secondary', '')}>افتراضي</button>}
                </div>
              </Field>
            </div>
            <div className="small muted">اترك اللون فارغًا لاستخدام ألوان ChinaDz الافتراضية.</div>
          </Card>

          <Card style={{ marginTop: '0.8rem' }}>
            <h3 className="br-card-title">📞 التواصل والرسالة</h3>
            <div className="row">
              <Field label="رقم الهاتف للتواصل">
                <input className="input" dir="ltr" value={f.phone} maxLength={25} disabled={!canEdit} placeholder="0555 00 00 00" onChange={(e) => set('phone', e.target.value)} />
              </Field>
              <Field label="رقم WhatsApp">
                <input className="input" dir="ltr" value={f.whatsapp} maxLength={25} disabled={!canEdit} placeholder="213555000000" onChange={(e) => set('whatsapp', e.target.value)} />
              </Field>
            </div>
            <Field label="عنوان المكتب">
              <input className="input" value={f.address} maxLength={200} disabled={!canEdit} placeholder="مثال: الجزائر العاصمة — باب الزوار" onChange={(e) => set('address', e.target.value)} />
            </Field>
            <Field label="رسالة ترحيبية قصيرة للزبائن">
              <textarea className="input" rows={2} maxLength={300} value={f.welcome} disabled={!canEdit} placeholder="مثال: مرحبًا بكم في مكتبنا — شحن آمن من الصين إلى الجزائر" onChange={(e) => set('welcome', e.target.value)} />
            </Field>
            <label className="br-toggle">
              <input type="checkbox" checked={!!f.show_contact} disabled={!canEdit} onChange={(e) => set('show_contact', e.target.checked)} />
              <span>إظهار معلومات التواصل (الهاتف / WhatsApp / العنوان) في صفحة التتبع العامة</span>
            </label>
            <div className="small muted">عند إلغاء التفعيل لن تظهر أي معلومات تواصل للزبون في صفحة التتبع.</div>
          </Card>

          {canEdit && (
            <div className="br-save-row">
              <button type="button" className="btn primary" onClick={save} disabled={busy}>{busy ? 'جاري الحفظ…' : '💾 حفظ التغييرات'}</button>
              {orig && <button type="button" className="btn" onClick={() => { setF(orig); setOk(''); setErr('') }} disabled={busy}>إلغاء التعديلات</button>}
            </div>
          )}
        </div>

        <div className="branding-preview">
          <div className="br-preview-title">👁 معاينة مباشرة</div>

          <div className="br-prev-label">صفحة التتبع (كما يراها الزبون)</div>
          <div className="br-prev">
            <div className="br-prev-head" style={{ background: grad }}>
              {f.logo ? <img src={imgSrc(f.logo)} alt="" className="br-prev-logo" /> : <span className="br-prev-logo-fallback">CD</span>}
              <div>
                <div className="br-prev-name">{f.name || 'ChinaDz'}</div>
                <div className="br-prev-sub">تتبع شحنتك من الصين إلى الجزائر</div>
              </div>
            </div>
            {f.cover ? <img src={imgSrc(f.cover)} alt="" className="br-prev-cover" /> : null}
            {f.welcome ? <div className="br-prev-welcome">👋 {f.welcome}</div> : null}
            <div className="br-prev-body">
              <div className="br-prev-search">
                <input className="input" dir="ltr" value="CD-XXXXXXXX" readOnly />
                <button type="button" className="btn primary" style={{ background: primary, borderColor: primary }}>تتبع</button>
              </div>
              {f.show_contact && (f.phone || f.whatsapp || f.address) ? (
                <div className="br-prev-contact">
                  {f.phone && <span>📱 {f.phone}</span>}
                  {f.whatsapp && <span>💬 WhatsApp</span>}
                  {f.address && <span>📍 {f.address}</span>}
                </div>
              ) : (
                <div className="small muted" style={{ textAlign: 'center' }}>معلومات التواصل غير ظاهرة للزبون</div>
              )}
            </div>
          </div>

          <div className="br-prev-label" style={{ marginTop: '0.8rem' }}>الفاتورة (قابلة للطباعة)</div>
          <div className="br-prev-invoice">
            <div className="br-prev-inv-head" style={{ background: grad }}>
              {f.logo ? <img src={imgSrc(f.logo)} alt="" className="br-prev-inv-logo" /> : <span className="br-prev-inv-logo-fallback">CD</span>}
              <div>
                <div className="br-prev-name" style={{ fontSize: '0.85rem' }}>{f.name || 'ChinaDz'}</div>
                <div className="br-prev-sub">فاتورة الزبون</div>
              </div>
            </div>
            <div className="br-prev-inv-body">
              {(f.phone || f.whatsapp || f.address) ? (
                <div className="br-prev-inv-contact">
                  {f.phone && <span dir="ltr">📞 {f.phone}</span>}
                  {f.whatsapp && <span dir="ltr">💬 {f.whatsapp}</span>}
                  {f.address && <span>📍 {f.address}</span>}
                </div>
              ) : <div className="small muted">لا توجد بيانات تواصل بعد</div>}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
