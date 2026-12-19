import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import api from '../api'
import SignaturePad from '../components/SignaturePad'
import { imgSrc } from '../components/ui'

const OP_SHORT = {
  china_to_traveler: 'استلام المسافر من مكتب الصين',
  traveler_to_algeria: 'استلام مكتب الجزائر من المسافر',
  algeria_to_customer: 'استلام الزبون من مكتب الجزائر'
}

// صفحة التوقيع العامة عبر QR — بلا حساب/تسجيل دخول، وبيانات محدودة جدًا (بلا معلومات حساسة)
export default function SignPage() {
  const { token } = useParams()
  const [state, setState] = useState({ loading: true, info: null, error: '', code: '' })
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [type, setType] = useState('customer')
  const [relation, setRelation] = useState('')
  const [signature, setSignature] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState(null)

  useEffect(() => {
    let alive = true
    api.get('/sign/' + encodeURIComponent(token))
      .then((r) => {
        if (!alive) return
        const info = r.data
        setState({ loading: false, info, error: '', code: '' })
        setType(info.signer_type_hint === 'customer' ? 'customer' : 'traveler')
        setName(info.signer_prefill_name || '')
        document.title = `توقيع إثبات الاستلام — ${info.office?.name || 'ChinaDz'}`
      })
      .catch((e) => {
        if (!alive) return
        const d = e.response?.data || {}
        setState({ loading: false, info: null, error: d.error || 'تعذر تحميل رابط التوقيع', code: d.code || (e.response?.status === 404 ? 'invalid' : 'error') })
      })
    return () => { alive = false }
  }, [token])

  const op = state.info?.operation
  const isCustomerOp = op === 'algeria_to_customer'
  const isRep = isCustomerOp && type === 'representative'

  const submit = async (e) => {
    e.preventDefault()
    if (submitting) return
    setErr('')
    if (name.trim().length < 2) return setErr(isRep ? 'أدخل اسم الشخص الذي استلم الشحنة' : isCustomerOp ? 'أدخل اسمك' : 'أدخل اسمك الكامل')
    if (isRep && relation.trim().length < 2) return setErr('أدخل صفتك (مثال: الأخ، الابن، الموظف)')
    if (!signature) return setErr('يرجى التوقيع في المساحة أولًا')
    setSubmitting(true)
    try {
      const r = await api.post('/sign/' + encodeURIComponent(token), {
        signer_name: name.trim(),
        signer_phone: phone.trim() || '',
        signer_type: isCustomerOp ? type : 'traveler',
        signer_role: isRep ? relation.trim() : '',
        signature
      })
      setDone({ signerName: name.trim(), operationLabel: r.data.operation_label || OP_SHORT[op] || '' })
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (e2) {
      setErr(e2.response?.data?.error || 'تعذر إرسال التوقيع — حاول مجددًا')
    } finally { setSubmitting(false) }
  }

  if (state.loading) {
    return <div className="loading-screen">جاري تحميل نموذج التوقيع…</div>
  }

  if (state.error) {
    const invalid = state.code === 'invalid' || state.code === 'error'
    return (
      <div className="sign-page">
        <div className="sign-wrap">
          <div className="sign-card sign-state">
            <div className="sign-state-ico">{state.code === 'expired' ? '⌛' : state.code === 'used' ? '🕒' : '🔒'}</div>
            <h2>{state.code === 'expired' ? 'انتهت صلاحية رابط التوقيع' : state.code === 'used' ? 'تم استخدام الرابط مسبقًا' : state.code === 'cancelled' ? 'تم إلغاء رابط التوقيع' : 'رابط التوقيع غير صالح'}</h2>
            <p className="muted">{state.error}</p>
            <p className="small muted">اطلب من الموظف إنشاء رمز QR جديد لإكمال عملية الاستلام.</p>
            <a className="btn" href="/">الموقع الرئيسي</a>
          </div>
          <div className="sign-disclaimer">ChinaDz — إثبات استلام إلكتروني داخل النظام.</div>
        </div>
      </div>
    )
  }

  if (done) {
    return (
      <div className="sign-page">
        <div className="sign-wrap">
          <div className="sign-card sign-state">
            <div className="sign-state-ico">✅</div>
            <h2>تم إرسال توقيعك بنجاح</h2>
            <p className="muted">تم حفظ إثبات الاستلام وإكمال العملية. يمكنك إغلاق هذه الصفحة الآن.</p>
            <div className="sign-done-meta">
              <div><span>العملية</span><b>{done.operationLabel}</b></div>
              <div><span>الموقّع</span><b>{done.signerName}</b></div>
            </div>
            <div className="sign-disclaimer">شكرًا لك — ChinaDz</div>
          </div>
        </div>
      </div>
    )
  }

  const info = state.info
  return (
    <div className="sign-page">
      <div className="sign-wrap">
        <div className="sign-head">
          {info.office?.logo ? <img className="sign-office-logo" src={imgSrc(info.office.logo)} alt="" /> : <span className="sign-office-logo-fallback">CD</span>}
          <div>
            <div className="sign-office-name">{info.office?.name || 'ChinaDz'}</div>
            <div className="sign-office-sub">إثبات استلام إلكتروني</div>
          </div>
        </div>

        <div className="sign-card">
          <div className="sign-op-badge">🔏 {info.operation_short || OP_SHORT[op]}</div>
          <div className="sign-code-row">شحنة: <b dir="ltr">{info.shipment_code}</b></div>
          <div className="sign-note">التوقيع أدناه يُستخدم كإثبات استلام الشحنة. لا تحتاج إلى حساب أو تسجيل دخول.</div>

          <form onSubmit={submit}>
            {isCustomerOp && (
              <div className="sign-choice-wrap">
                <div className="sign-label">من يستلم الشحنة؟</div>
                <div className="sign-choice-row">
                  <button type="button" className={`sig-choice ${type === 'customer' ? 'on' : ''}`} onClick={() => { setType('customer'); setRelation('') }}>👤 أنا الزبون</button>
                  <button type="button" className={`sig-choice ${type === 'representative' ? 'on' : ''}`} onClick={() => setType('representative')}>👥 أستلم نيابة عن الزبون</button>
                </div>
              </div>
            )}

            <label className="sign-label" htmlFor="sign-name">{isRep ? 'اسم الشخص الذي استلم الشحنة' : isCustomerOp ? 'اسمك الكامل' : 'اسمك الكامل (المسافر)'}</label>
            <input id="sign-name" className="input sign-input" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="الاسم واللقب" autoComplete="name" />

            {isRep && (
              <>
                <label className="sign-label" htmlFor="sign-rel">صفتك (نيابة عن الزبون)</label>
                <input id="sign-rel" className="input sign-input" value={relation} maxLength={80} onChange={(e) => setRelation(e.target.value)} placeholder="مثال: الأخ، الابن، الموظف" />
              </>
            )}

            <label className="sign-label" htmlFor="sign-phone">رقم الهاتف (اختياري)</label>
            <input id="sign-phone" className="input sign-input" dir="ltr" value={phone} maxLength={25} onChange={(e) => setPhone(e.target.value)} placeholder="05xx xxx xxx" inputMode="tel" autoComplete="tel" />

            <div className="sign-label">التوقيع <span className="muted small">— وقّع بإصبعك داخل المربع</span></div>
            <SignaturePad onChange={setSignature} disabled={submitting} height={240} />

            {err && <div className="sign-error">⚠️ {err}</div>}

            <button type="submit" className="btn primary sign-submit" disabled={submitting || !signature}>
              {submitting ? 'جاري إرسال التوقيع…' : '✅ إرسال التوقيع وإكمال الاستلام'}
            </button>
            <div className="sign-note" style={{ marginTop: '0.7rem' }}>بعد الإرسال لا يمكن تعديل التوقيع. تأكد من صحته قبل الضغط.</div>
          </form>
        </div>

        <div className="sign-disclaimer">
          هذا التوقيع المرسوم على الشاشة يمثل إثبات استلام إلكترونيًا داخل نظام ChinaDz، وليس توقيعًا رقميًا موثقًا بشهادة إلكترونية أو اعتماد قانوني رسمي.
        </div>
      </div>
    </div>
  )
}
