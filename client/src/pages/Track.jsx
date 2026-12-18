import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import api from '../api'
import { imgSrc } from '../components/ui'

const CODE_RE = /^CD-[A-Z0-9]{8}$/
const STAGE_ICONS = {
  china_office: '📦',
  china_airport: '✈️',
  algeria_airport: '🛬',
  customs: '🛃',
  to_office: '🚚',
  arrived_office: '🏢'
}

function fmtDateTime(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d)) return ''
  return d.toLocaleString('ar-DZ', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function fmtDateOnly(v) {
  if (!v) return ''
  const d = new Date(String(v).replace(' ', 'T'))
  if (isNaN(d)) return String(v)
  return d.toLocaleDateString('ar-DZ', { day: 'numeric', month: 'long', year: 'numeric' })
}

export default function Track({ preloadedOffice = null, scoped = false }) {
  const { code: paramCode } = useParams()
  const nav = useNavigate()
  const [input, setInput] = useState('')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const load = async (raw) => {
    const code = String(raw || '').trim().toUpperCase()
    setData(null); setError('')
    if (!CODE_RE.test(code)) {
      setError('صيغة الكود غير صحيحة — الكود يبدأ بـ CD- ويتكون من 8 خانات، مثال: CD-AB12CD34')
      return
    }
    setLoading(true)
    try {
      const r = await api.get('/tracking/' + encodeURIComponent(code))
      setData(r.data.shipment)
    } catch (e) {
      const st = e?.response?.status
      if (st === 404) setError(scoped ? `لم نعثر على شحنة بهذا الكود${preloadedOffice?.name ? ' في ' + preloadedOffice.name : ''} — تأكد من الكود وحاول مرة أخرى` : 'لم نعثر على شحنة بهذا الكود — تأكد من الكود وحاول مرة أخرى')
      else if (st === 400) setError(e?.response?.data?.error || 'صيغة الكود غير صحيحة')
      else if (st === 429) setError('محاولات كثيرة — يرجى المحاولة بعد قليل')
      else setError('تعذر الاتصال بالخادم — تحقق من الإنترنت وحاول مجددًا')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    const prev = document.title
    const name = data?.office?.name || preloadedOffice?.name || ''
    document.title = name ? `تتبع شحنتك — ${name}` : 'تتبع شحنتك — ChinaDz'
    return () => { document.title = prev }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.office?.name, preloadedOffice?.name])

  useEffect(() => {
    if (paramCode) {
      const c = decodeURIComponent(paramCode).trim().toUpperCase()
      setInput(c)
      load(c)
    } else {
      setInput(''); setData(null); setError(''); setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramCode])

  const submit = (e) => {
    e.preventDefault()
    const code = input.trim().toUpperCase()
    if (!CODE_RE.test(code)) {
      setError('صيغة الكود غير صحيحة — الكود يبدأ بـ CD- ويتكون من 8 خانات، مثال: CD-AB12CD34')
      return
    }
    if (code === String(paramCode || '').toUpperCase()) load(code)
    else { setError(''); setData(null); nav('/track/' + encodeURIComponent(code)) }
  }

  const doneCount = data ? data.stages.filter((s) => s.state === 'done').length : 0
  const totalCount = data ? data.stages.length : 0
  const pct = totalCount ? Math.round((doneCount / totalCount) * 100) : 0
  const officeBrand = data?.office || preloadedOffice || null
  const pageStyle = officeBrand && (officeBrand.primary || officeBrand.secondary)
    ? { '--trk-brand': officeBrand.primary || '#1d4ed8', '--trk-brand2': officeBrand.secondary || '#60a5fa' }
    : undefined
  const contact = officeBrand?.contact || null

  return (
    <div className="trk-page" style={pageStyle}>
      <div className="trk-wrap">
        <header className="trk-head">
          <div className="trk-brand">
            <span className="trk-logo">CD</span>
            <div>
              <div className="trk-brand-name">ChinaDz</div>
              <div className="trk-brand-sub">{scoped && officeBrand ? `تتبع شحنات ${officeBrand.name}` : 'تتبع شحنتك من الصين إلى الجزائر'}</div>
            </div>
          </div>
          {officeBrand && (
            <div className="trk-office">
              {officeBrand.logo ? <img className="trk-office-logo" src={imgSrc(officeBrand.logo)} alt="" /> : null}
              <span className="trk-office-name">{officeBrand.name}</span>
            </div>
          )}
        </header>

        {officeBrand?.cover && (
          <div className="trk-cover"><img src={imgSrc(officeBrand.cover)} alt="" /></div>
        )}

        <form className="trk-search" onSubmit={submit} noValidate>
          <label className="trk-search-label" htmlFor="trk-code">كود الشحنة</label>
          <div className="trk-search-row">
            <input
              id="trk-code"
              className="input trk-input"
              dir="ltr"
              inputMode="text"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck="false"
              placeholder="CD-XXXXXXXX"
              value={input}
              onChange={(e) => setInput(e.target.value.toUpperCase())}
            />
            <button type="submit" className="btn primary trk-search-btn" disabled={loading}>
              {loading ? '…' : '🔍 تتبع'}
            </button>
          </div>
          <div className="trk-search-hint">{scoped && officeBrand ? `هذه الصفحة خاصة بشحنات ${officeBrand.name} — أدخل الكود المكوّن من 11 خانة` : 'أدخل الكود المكوّن من 11 خانة (مثال: CD-AB12CD34)'}</div>
        </form>

        {!loading && officeBrand?.welcome && <div className="trk-welcome">👋 {officeBrand.welcome}</div>}

        {loading && (
          <div className="trk-state">
            <span className="trk-spinner" /> جاري البحث عن شحنتك…
          </div>
        )}

        {!loading && error && (
          <div className="trk-error" role="alert">⚠️ {error}</div>
        )}

        {!loading && !error && !data && (
          <div className="trk-empty">
            <div className="trk-empty-ico">📦</div>
            <div className="trk-empty-title">تابع شحنتك بسهولة</div>
            <div className="trk-empty-sub">
              {scoped && officeBrand
                ? `أدخل كود الشحنة الذي زوّدك به ${officeBrand.name} لعرض حالتها ومحطاتها لحظة بلحظة.`
                : 'أدخل كود الشحنة الذي زوّدك به المكتب أعلاه لعرض حالتها ومحطاتها لحظة بلحظة.'}
            </div>
          </div>
        )}

        {!loading && data && (
          <>
            <div className="trk-card trk-hero">
              <div className="trk-hero-top">
                <div>
                  <div className="trk-kicker">كود الشحنة</div>
                  <div className="trk-code" dir="ltr">{data.code}</div>
                </div>
                <span className={`trk-pill tone-${data.status_tone || 'blue'}`}>{data.status_label}</span>
              </div>

              {data.description && <div className="trk-desc">{data.description}</div>}

              <div className="trk-chips">
                {data.pieces != null && <span className="trk-chip">📦 {data.pieces} قطعة</span>}
                {data.weight_kg != null && <span className="trk-chip">⚖️ {data.weight_kg} كلغ</span>}
                {data.departure_date && (
                  <span className="trk-chip">🛫 موعد الرحلة: {fmtDateOnly(data.departure_date)}</span>
                )}
                {data.expected_arrival && (
                  <span className="trk-chip">📅 الوصول المتوقع: {fmtDateOnly(data.expected_arrival)}</span>
                )}
              </div>

              <div className="trk-progress">
                <div className="trk-progress-bar"><span style={{ width: pct + '%' }} /></div>
                <div className="trk-progress-text">{doneCount} من {totalCount} مراحل مكتملة</div>
              </div>
            </div>

            <div className="trk-card">
              <h3 className="trk-card-title">📋 مراحل الشحن</h3>
              <ol className="trk-steps">
                {data.stages.map((st) => (
                  <li key={st.stage} className={`trk-step ${st.state}`}>
                    <div className="trk-step-mark">
                      <span className="trk-step-icon">{STAGE_ICONS[st.stage] || '•'}</span>
                    </div>
                    <div className="trk-step-body">
                      <div className="trk-step-head">
                        <span className="trk-step-label">{st.label}</span>
                        {st.state === 'done' && <span className="trk-badge ok">✓ مكتملة</span>}
                        {st.state === 'current' && <span className="trk-badge now">المرحلة الحالية</span>}
                        {st.state === 'upcoming' && (
                          <span className="trk-badge wait">{data.delivered ? 'لم تُسجَّل' : 'قادمة'}</span>
                        )}
                      </div>
                      {st.done_at && <div className="trk-step-date">{fmtDateTime(st.done_at)}</div>}
                      {st.photo && (
                        <a href={imgSrc(st.photo)} target="_blank" rel="noreferrer" className="trk-photo-link">
                          <img src={imgSrc(st.photo)} alt={st.label} className="trk-photo" loading="lazy" />
                        </a>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            </div>

            <div className="trk-card">
              <div className="trk-flags">
                <div className={`trk-flag ${data.arrived_algeria ? 'ok' : ''}`}>
                  <span className="trk-flag-ico">{data.arrived_algeria ? '✅' : '⏳'}</span>
                  <div>
                    <div className="trk-flag-title">الوصول إلى مكتب الجزائر</div>
                    <div className="trk-flag-sub">{data.arrived_algeria ? 'وصلت الشحنة إلى مكتب الجزائر' : 'لم تصل بعد'}</div>
                  </div>
                </div>
                <div className={`trk-flag ${data.delivered ? 'ok' : ''}`}>
                  <span className="trk-flag-ico">{data.delivered ? '🎉' : '⏳'}</span>
                  <div>
                    <div className="trk-flag-title">التسليم للزبون</div>
                    <div className="trk-flag-sub">{data.delivered ? 'تم تسليم الشحنة بنجاح' : 'لم يتم التسليم بعد'}</div>
                  </div>
                </div>
              </div>
              {data.last_update_at && (
                <div className="trk-updated">آخر تحديث: {fmtDateTime(data.last_update_at)}</div>
              )}
            </div>
          </>
        )}

        {!loading && contact && (contact.phone || contact.whatsapp || contact.address) && (
          <div className="trk-card trk-contact">
            <h3 className="trk-card-title">📞 تواصل معنا</h3>
            {contact.phone && (
              <a className="trk-contact-row" href={'tel:' + String(contact.phone).replace(/\s/g, '')}>
                📱 <span dir="ltr">{contact.phone}</span>
              </a>
            )}
            {contact.whatsapp && (
              <a className="trk-contact-row" href={'https://wa.me/' + String(contact.whatsapp).replace(/[^\d]/g, '')} target="_blank" rel="noreferrer">
                💬 واتساب: <span dir="ltr">{contact.whatsapp}</span>
              </a>
            )}
            {contact.address && <div className="trk-contact-row">📍 {contact.address}</div>}
          </div>
        )}

        <footer className="trk-foot">
          ChinaDz — منصة شحن السلع من الصين إلى الجزائر
          <div className="trk-foot-sub">للاستفسار تواصل مع المكتب الذي تعاملت معه</div>
        </footer>
      </div>
    </div>
  )
}
