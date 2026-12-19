import { useEffect, useRef, useState } from 'react'
import api from '../api'
import { ErrorBox, Field, Modal } from './ui'
import SignaturePad from './SignaturePad'

const OP_SHORT = {
  china_to_traveler: 'استلام المسافر من مكتب الصين',
  traveler_to_algeria: 'استلام مكتب الجزائر من المسافر',
  algeria_to_customer: 'استلام الزبون من مكتب الجزائر'
}
const OP_HINT = {
  china_to_traveler: 'يوقّع المسافر لإثبات استلام الشحنة من مكتب الصين.',
  traveler_to_algeria: 'يوقّع المسافر لإثبات تسليم الشحنة إلى مكتب الجزائر.',
  algeria_to_customer: 'يوقّع الزبون (أو من ينوب عنه) لإثبات استلام الشحنة النهائي.'
}
const fmtRemaining = (s) => {
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${m}:${String(r).padStart(2, '0')}`
}

// نافذة توقيع إثبات الاستلام — طريقتان: هاتف الموظف (توقيع مباشر) أو QR (توقيع على هاتف الموقّع)
export default function SignatureModal({ shipment, operation, payload = {}, defaultName = '', onClose, onSuccess }) {
  const [method, setMethod] = useState('device')
  const [signerName, setSignerName] = useState(defaultName || '')
  const [signerPhone, setSignerPhone] = useState('')
  const [signerType, setSignerType] = useState('customer')
  const [signerRole, setSignerRole] = useState('')
  const [signature, setSignature] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [err, setErr] = useState('')
  const [success, setSuccess] = useState(null)

  // QR
  const [qr, setQr] = useState(null)
  const [qrState, setQrState] = useState('idle') // idle | creating | waiting | used | expired | cancelled | error
  const [qrErr, setQrErr] = useState('')
  const [remaining, setRemaining] = useState(0)
  const [copied, setCopied] = useState(false)
  const qrRef = useRef(null)
  const finishingRef = useRef(false)
  const qrSeqRef = useRef(0)
  qrRef.current = qr

  const isRep = operation === 'algeria_to_customer' && signerType === 'representative'

  // إنشاء رمز QR عند اختيار الطريقة (فقط في الحالة idle — بعد الإلغاء/الانتهاء يظهر خيار إنشاء رمز جديد)
  useEffect(() => {
    if (method !== 'qr' || qr || qrState !== 'idle') return
    const seq = ++qrSeqRef.current
    setQrErr(''); setQrState('creating')
    api.post('/evidence/requests', { shipment_id: shipment.id, operation, payload })
      .then((r) => { if (qrSeqRef.current !== seq) return; setQr(r.data.request); setQrState('waiting') })
      .catch((e) => { if (qrSeqRef.current !== seq) return; setQrState('error'); setQrErr(e.response?.data?.error || 'تعذر إنشاء رمز QR — حاول مجددًا') })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [method, qr, qrState])

  // عدّاد صلاحية الرمز
  useEffect(() => {
    if (method !== 'qr' || !qr) return
    const end = new Date(qr.expires_at).getTime()
    const calc = () => {
      const s = Math.max(0, Math.floor((end - Date.now()) / 1000))
      setRemaining(s)
      if (s <= 0) setQrState((st) => (st === 'waiting' ? 'expired' : st))
    }
    calc()
    const iv = setInterval(calc, 1000)
    return () => clearInterval(iv)
  }, [method, qr])

  const finishQr = async (status) => {
    if (finishingRef.current) return
    finishingRef.current = true
    try {
      const evId = status?.evidence_id
      let evidence = null
      if (evId) { try { const e = await api.get('/evidence/' + evId); evidence = e.data.evidence } catch {} }
      let ship = null
      try { const sr = await api.get('/shipments/' + shipment.id); ship = sr.data.shipment } catch {}
      const allocation = evidence?.allocation_id ? (ship?.allocations || []).find((a) => a.id === evidence.allocation_id) || null : null
      const res = { evidenceId: evId, evidence, shipment: ship, allocation, qr: true }
      setSuccess({ operation, signerName: evidence?.signer_name || 'الموقّع', method: 'qr', evidenceId: evId })
      onSuccess && onSuccess(res)
    } finally {
      finishingRef.current = false
    }
  }

  // متابعة حالة طلب QR
  useEffect(() => {
    if (method !== 'qr' || !qr || qrState !== 'waiting') return
    let alive = true
    const tick = async () => {
      try {
        const r = await api.get('/evidence/requests/' + qr.id)
        if (!alive) return
        if (r.data.status === 'used') { setQrState('used'); finishQr(r.data) }
        else if (r.data.status === 'expired') setQrState('expired')
        else if (r.data.status === 'cancelled') setQrState('cancelled')
      } catch {}
    }
    const iv = setInterval(tick, 2200)
    return () => { alive = false; clearInterval(iv) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [method, qr, qrState])

  const cancelQr = async () => {
    if (qr && qrState === 'waiting') { try { await api.post(`/evidence/requests/${qr.id}/cancel`) } catch {} }
    // لا ننشئ رمزًا جديدًا تلقائيًا — نعرض حالة «تم الإلغاء» مع زر إنشاء رمز جديد
    setQrState('cancelled'); setQrErr('')
  }

  const closeAll = () => {
    qrSeqRef.current++
    if (qr && qrState === 'waiting') { try { api.post(`/evidence/requests/${qr.id}/cancel`).catch(() => {}) } catch {} }
    onClose && onClose()
  }

  const switchMethod = (m) => {
    if (m === method) return
    qrSeqRef.current++
    if (qr && qrState === 'waiting') { try { api.post(`/evidence/requests/${qr.id}/cancel`).catch(() => {}) } catch {} }
    setQr(null); setQrState('idle'); setQrErr('')
    setErr('')
    setMethod(m)
  }

  const submitDevice = async () => {
    if (submitting) return
    setErr('')
    if (!signature) return setErr('يرجى التوقيع في المساحة أولًا')
    const name = signerName.trim()
    if (name.length < 2) return setErr(isRep ? 'أدخل اسم الشخص الذي استلم الشحنة' : 'أدخل اسم الموقّع')
    if (isRep && signerRole.trim().length < 2) return setErr('أدخل صفة المستلم (مثال: الأخ، الابن، الموظف)')
    setSubmitting(true)
    try {
      const body = { signature, signer_name: name, signer_phone: signerPhone.trim() || '' }
      let r
      if (operation === 'china_to_traveler') {
        if (payload.kind === 'allocation') r = await api.post(`/shipments/${shipment.id}/allocations`, { ...payload, ...body })
        else r = await api.post(`/shipments/${shipment.id}/deliver-goods`, { ...payload, ...body })
      } else if (operation === 'traveler_to_algeria') {
        r = await api.post(`/shipments/${shipment.id}/confirm-arrival`, body)
      } else {
        r = await api.post(`/shipments/${shipment.id}/deliver`, { ...body, signer_type: signerType, signer_role: isRep ? signerRole.trim() : '' })
      }
      const res = { ...r.data, evidenceId: r.data.evidence_id, shipment: r.data.shipment || null, allocation: r.data.allocation || null }
      setSuccess({ operation, signerName: name, method: 'device', evidenceId: res.evidenceId })
      onSuccess && onSuccess(res)
    } catch (e) {
      setErr(e.response?.data?.error || 'تعذر حفظ التوقيع — حاول مجددًا')
    } finally { setSubmitting(false) }
  }

  const copyLink = async () => {
    if (!qr?.url) return
    try { await navigator.clipboard.writeText(qr.url); setCopied(true); setTimeout(() => setCopied(false), 1600) } catch { setErr('انسخ الرابط يدويًا: ' + qr.url) }
  }

  return (
    <Modal title={`🔏 إثبات استلام — ${OP_SHORT[operation] || ''}`} onClose={closeAll} wide>
      {success ? (
        <div className="sig-success">
          <div className="sig-success-ico">✅</div>
          <h3>تم حفظ التوقيع وإكمال العملية</h3>
          <div className="small muted">{OP_SHORT[operation]} — شحنة {shipment.code}</div>
          <div className="sig-success-meta">الموقّع: <b>{success.signerName}</b> · الطريقة: <b>{success.method === 'qr' ? 'QR Code' : 'هاتف الموظف'}</b></div>
          <div className="sig-success-actions"><button type="button" className="btn primary" onClick={closeAll}>إغلاق</button></div>
        </div>
      ) : (
        <>
          <div className="sig-head">
            <div>
              <div className="sig-op">{OP_SHORT[operation]}</div>
              <div className="small muted">شحنة: <b dir="ltr">{shipment.code}</b> — {OP_HINT[operation]}</div>
              <div className="sig-target">
                <span>👤 الموقّع المطلوب:</span>
                <b>
                  {operation === 'algeria_to_customer'
                    ? (isRep ? (signerName.trim() || 'شخص ينوب عن الزبون') : (signerName.trim() || shipment.client_name || 'الزبون'))
                    : (signerName.trim() || 'المسافر')}
                </b>
                <span className="muted small">
                  {operation === 'algeria_to_customer' ? (isRep ? `— نائب عن الزبون: ${shipment.client_name || '—'}` : '— الزبون') : '— المسافر'}
                </span>
              </div>
            </div>
          </div>
          <ErrorBox>{err}</ErrorBox>

          <div className="sig-tabs" role="tablist">
            <button type="button" className={`sig-tab ${method === 'device' ? 'on' : ''}`} onClick={() => switchMethod('device')}>
              <span className="sig-tab-ico">📱</span>
              <span><b>التوقيع على هاتف الموظف</b><small>سلّم الهاتف للموقّع ليوقّع بإصبعه</small></span>
            </button>
            <button type="button" className={`sig-tab ${method === 'qr' ? 'on' : ''}`} onClick={() => switchMethod('qr')}>
              <span className="sig-tab-ico">🔳</span>
              <span><b>التوقيع عبر QR Code</b><small>امسح الرمز بكاميرا الهاتف ويوقّع بنفسه</small></span>
            </button>
          </div>

          {method === 'device' && (
            <div className="sig-body">
              {operation === 'algeria_to_customer' && (
                <div className="sig-rep">
                  <div className="small muted mb">من استلم الشحنة؟</div>
                  <div className="sig-choice-row">
                    <button type="button" className={`sig-choice ${signerType === 'customer' ? 'on' : ''}`} onClick={() => { setSignerType('customer'); setSignerRole('') }}>👤 الزبون نفسه</button>
                    <button type="button" className={`sig-choice ${signerType === 'representative' ? 'on' : ''}`} onClick={() => { setSignerType('representative'); if (!signerName.trim()) setSignerName('') }}>👥 شخص ينوب عنه</button>
                  </div>
                  {isRep && <div className="small muted">سيُسجَّل أن المستلم نائب عن الزبون: <b>{shipment.client_name || '—'}</b></div>}
                </div>
              )}

              <div className="row">
                <Field label={isRep ? 'اسم الشخص الذي استلم الشحنة' : operation === 'algeria_to_customer' ? 'اسم الزبون' : 'اسم المسافر'}>
                  <input className="input" value={signerName} maxLength={120} onChange={(e) => setSignerName(e.target.value)} placeholder={isRep ? 'الاسم الكامل' : 'الاسم الكامل'} />
                </Field>
                {isRep ? (
                  <Field label="صفة المستلم (نيابة عن الزبون)">
                    <input className="input" value={signerRole} maxLength={80} onChange={(e) => setSignerRole(e.target.value)} placeholder="مثال: الأخ، الابن، الموظف" />
                  </Field>
                ) : (
                  <Field label="رقم الهاتف (اختياري)">
                    <input className="input" dir="ltr" value={signerPhone} maxLength={25} onChange={(e) => setSignerPhone(e.target.value)} placeholder="05xx xxx xxx" />
                  </Field>
                )}
              </div>
              {isRep && (
                <Field label="رقم الهاتف (اختياري)">
                  <input className="input" dir="ltr" value={signerPhone} maxLength={25} onChange={(e) => setSignerPhone(e.target.value)} placeholder="05xx xxx xxx" />
                </Field>
              )}

              <div className="sig-pad-label">التوقيع <span className="muted small">— يُحفظ الإثبات بعد التأكيد فقط</span></div>
              <SignaturePad onChange={setSignature} disabled={submitting} />

              <div className="sig-actions">
                <button type="button" className="btn" onClick={closeAll} disabled={submitting}>إلغاء</button>
                <button type="button" className="btn primary sig-confirm" onClick={submitDevice} disabled={submitting || !signature}>
                  {submitting ? 'جاري الحفظ…' : '✅ تأكيد التوقيع وإكمال العملية'}
                </button>
              </div>
            </div>
          )}

          {method === 'qr' && (
            <div className="sig-body sig-qr-panel">
              {qrState === 'creating' && <div className="sig-qr-loading">جاري إنشاء رمز QR…</div>}
              {qrState === 'error' && (
                <div className="sig-qr-error">
                  <ErrorBox>{qrErr || 'تعذر إنشاء رمز QR'}</ErrorBox>
                  <button type="button" className="btn" onClick={() => { setQr(null); setQrState('idle') }}>إعادة المحاولة</button>
                </div>
              )}
              {qr && (qrState === 'waiting' || qrState === 'used') && (
                <>
                  <div className="sig-qr-wrap">
                    {qr.qr_data_url ? <img className="sig-qr-img" src={qr.qr_data_url} alt="رمز QR للتوقيع" /> : <div className="sig-qr-fallback">تعذر عرض الرمز — استخدم الرابط أدناه</div>}
                    <div className="sig-qr-info">
                      <div className="sig-qr-title">اطلب من {operation === 'algeria_to_customer' ? 'الزبون' : 'المسافر'} مسح الرمز بكاميرا هاتفه</div>
                      <div className="sig-qr-hint">سيُفتح له نموذج بسيط بدون تسجيل دخول: يدخل اسمه ويوقّع بإصبعه، ثم تُحفظ العملية تلقائيًا.</div>
                      <div className="sig-qr-timer">⏳ صالح لمدة <b>{fmtRemaining(remaining)}</b></div>
                      <div className="sig-qr-link-row">
                        <a className="sig-qr-link" href={qr.url} target="_blank" rel="noreferrer" dir="ltr">{qr.url}</a>
                        <button type="button" className="btn sm" onClick={copyLink}>{copied ? '✓ تم النسخ' : '📋 نسخ الرابط'}</button>
                      </div>
                      <div className="sig-qr-actions">
                        <button type="button" className="btn sm" onClick={cancelQr} disabled={qrState === 'used'}>إلغاء الرمز</button>
                        <button type="button" className="btn sm" onClick={closeAll}>إخفاء</button>
                      </div>
                    </div>
                  </div>
                  <div className="sig-qr-wait">⏳ بانتظار توقيع الموقّع… (تُحدَّث الحالة تلقائيًا)</div>
                </>
              )}
              {(qrState === 'expired' || qrState === 'cancelled') && (
                <div className="sig-qr-expired">
                  <div className="sig-qr-expired-ico">⌛</div>
                  <h4>{qrState === 'expired' ? 'انتهت صلاحية رمز QR' : 'تم إلغاء رمز QR'}</h4>
                  <div className="small muted mb">لم يتم توقيع أي إثبات. أنشئ رمزًا جديدًا لإكمال العملية.</div>
                  <div className="sig-qr-actions">
                    <button type="button" className="btn primary" onClick={() => { setQr(null); setQrState('idle') }}>🔳 إنشاء رمز جديد</button>
                    <button type="button" className="btn" onClick={() => switchMethod('device')}>📱 التوقيع على هاتف الموظف</button>
                  </div>
                </div>
              )}
              <div className="sig-qr-note">🔒 الرابط مؤقت ومرتبط بهذه الشحنة وهذه العملية فقط، ويُستخدم مرة واحدة. لا يظهر للموقّع أي معلومات مالية أو شخصية حساسة.</div>
            </div>
          )}
        </>
      )}
    </Modal>
  )
}
