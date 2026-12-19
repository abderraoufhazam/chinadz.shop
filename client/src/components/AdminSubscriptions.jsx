import { useEffect, useState } from 'react'
import api from '../api'
import { Badge, Card, Empty, ErrorBox, Field, Modal, Stat, SuccessBox, fmt, fmtDate } from './ui'

const PLAN_OPTS = [{ v: 3, l: '3 أشهر' }, { v: 6, l: '6 أشهر' }, { v: 12, l: 'سنة كاملة (12 شهرًا)' }]
const PAY_OPTS = [
  { v: 'alipay', l: 'Alipay' },
  { v: 'baridimob', l: 'BaridiMob (بريدي موب)' },
  { v: 'cash', l: 'نقدًا يدًا بيد' }
]
const PAY_LBL = { alipay: 'Alipay', baridimob: 'BaridiMob', cash: 'نقدًا' }

function subBadge(st) {
  if (st === 'active') return <Badge color="green">نشط</Badge>
  if (st === 'expired') return <Badge color="red">منتهي</Badge>
  return <Badge color="amber">بدون اشتراك</Badge>
}

export default function AdminSubscriptions() {
  const [tab, setTab] = useState('offices')
  const [ov, setOv] = useState(null)
  const [offices, setOffices] = useState([])
  const [settings, setSettings] = useState({ phone: '', whatsapp: '', email: '', price_3m: 0, price_6m: 0, price_12m: 0 })
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [detail, setDetail] = useState(null)
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  const [activating, setActivating] = useState(null)
  const [pending, setPending] = useState([])
  const [approving, setApproving] = useState(null)

  const load = () => {
    api.get('/subscriptions/overview').then((r) => setOv(r.data)).catch(() => {})
    api.get('/subscriptions/offices').then((r) => setOffices(r.data.offices || [])).catch(() => {})
    api.get('/subscriptions/settings').then((r) => setSettings(r.data.settings || {})).catch(() => {})
    api.get('/subscriptions/pending').then((r) => setPending(r.data.requests || [])).catch(() => {})
  }
  useEffect(() => { load() }, [])

  const openDetail = (o) => {
    api.get('/subscriptions/offices/' + o.id).then((r) => setDetail(r.data)).catch((e) => setErr(e.response?.data?.error || 'خطأ'))
  }

  const filtered = offices.filter((o) => {
    const q = search.trim().toLowerCase()
    if (q && !(o.name?.toLowerCase().includes(q) || o.owner_name?.toLowerCase().includes(q))) return false
    if (filter === 'active' && o.sub_status !== 'active') return false
    if (filter === 'expired' && o.sub_status !== 'expired') return false
    if (filter === 'none' && o.sub_status !== 'none') return false
    return true
  })

  const saveSettings = async () => {
    setErr(''); setOk('')
    try {
      await api.put('/subscriptions/settings', settings)
      setOk('تم حفظ الإعدادات ✓')
    } catch (e) { setErr(e.response?.data?.error || 'خطأ') }
  }

  return (
    <div className="mt">
      <div className="between mb">
        <h1 style={{ margin: 0 }}>إدارة الاشتراكات</h1>
        <div className="tabs">
          <button className={`btn sm ${tab === 'offices' ? 'primary' : ''}`} onClick={() => setTab('offices')}>المكاتب والاشتراكات</button>
          <button className={`btn sm ${tab === 'settings' ? 'primary' : ''}`} onClick={() => setTab('settings')}>الإعدادات</button>
        </div>
      </div>
      <ErrorBox>{err}</ErrorBox>
      <SuccessBox>{ok}</SuccessBox>

      {tab === 'settings' ? (
        <Card>
          <h2>أسعار الاشتراكات</h2>
          <div className="row">
            <Field label="سعر 3 أشهر (دج)"><input className="input" type="number" value={settings.price_3m} onChange={(e) => setSettings({ ...settings, price_3m: e.target.value })} /></Field>
            <Field label="سعر 6 أشهر (دج)"><input className="input" type="number" value={settings.price_6m} onChange={(e) => setSettings({ ...settings, price_6m: e.target.value })} /></Field>
            <Field label="سعر سنة (دج)"><input className="input" type="number" value={settings.price_12m} onChange={(e) => setSettings({ ...settings, price_12m: e.target.value })} /></Field>
          </div>
          <h2 style={{ marginTop: '1rem' }}>بيانات التواصل (تظهر في صفحة انتهاء الاشتراك)</h2>
          <div className="row">
            <Field label="رقم الهاتف"><input className="input" dir="ltr" value={settings.phone} onChange={(e) => setSettings({ ...settings, phone: e.target.value })} /></Field>
            <Field label="رقم WhatsApp"><input className="input" dir="ltr" value={settings.whatsapp} onChange={(e) => setSettings({ ...settings, whatsapp: e.target.value })} /></Field>
            <Field label="البريد الإلكتروني"><input className="input" dir="ltr" value={settings.email} onChange={(e) => setSettings({ ...settings, email: e.target.value })} /></Field>
          </div>
          <button className="btn primary mt" onClick={saveSettings}>💾 حفظ الإعدادات</button>
        </Card>
      ) : (
        <>
          {ov && (
            <div className="grid grid-4 mb">
              <Stat label="المكاتب الصينية" value={ov.total_offices} />
              <Stat label="اشتراكات نشطة" value={ov.active_subscriptions} color="green" />
              <Stat label="منتهية" value={ov.expired_subscriptions} color="red" />
              <Stat label="لم تشترك أبدًا" value={ov.never_subscribed} color="amber" />
              <Stat label="تنتهي خلال 7 أيام" value={ov.expiring_7d} color="amber" />
              <Stat label="إجمالي الإيرادات" value={fmt(ov.total_revenue)} color="green" />
            </div>
          )}
          {pending.length > 0 && (
            <Card style={{ marginBottom: '0.8rem' }}>
              <h2>🔔 طلبات تجديد بانتظار التأكيد ({pending.length})</h2>
              <div className="table-wrap"><table>
                <thead><tr><th>المكتب</th><th>المدة المطلوبة</th><th>تاريخ الطلب</th><th></th></tr></thead>
                <tbody>
                  {pending.map((r) => (
                    <tr key={r.id}>
                      <td><b>{r.office_name || '—'}</b></td>
                      <td>{r.plan_label || (r.plan_months + ' شهر')}</td>
                      <td dir="ltr">{fmtDate(r.created_at)}</td>
                      <td><button className="btn sm primary" onClick={() => setApproving(r)}>تأكيد الدفع</button></td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            </Card>
          )}
          <div className="flex mb" style={{ gap: 8, flexWrap: 'wrap' }}>
            <input className="input" style={{ maxWidth: 260 }} placeholder="بحث باسم المكتب أو صاحبه…" value={search} onChange={(e) => setSearch(e.target.value)} />
            <select className="input" style={{ maxWidth: 180 }} value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="all">كل الحالات</option>
              <option value="active">نشط</option>
              <option value="expired">منتهي</option>
              <option value="none">بدون اشتراك</option>
            </select>
          </div>
          <Card>
            <h2>المكاتب ({filtered.length})</h2>
            {filtered.length === 0 ? <Empty text="لا مكاتب" /> : (
              <div className="table-wrap"><table>
                <thead><tr><th>المكتب</th><th>الصاحب</th><th>الهاتف</th><th>البريد</th><th>الحالة</th><th>النوع</th><th>النهاية</th><th>المتبقي</th><th></th></tr></thead>
                <tbody>
                  {filtered.map((o) => (
                    <tr key={o.id}>
                      <td><b>{o.name}</b></td>
                      <td>{o.owner_name || '—'}</td>
                      <td dir="ltr">{o.owner_phone || o.phone || '—'}</td>
                      <td dir="ltr">{o.owner_email || '—'}</td>
                      <td>{subBadge(o.sub_status)}</td>
                      <td>{o.subscription?.plan_label || '—'}</td>
                      <td dir="ltr">{o.subscription?.end_date ? fmtDate(o.subscription.end_date) : '—'}</td>
                      <td>{o.sub_status === 'active' ? (o.days_left + ' يوم') : '—'}</td>
                      <td style={{ whiteSpace: 'nowrap' }}><button className="btn sm primary" onClick={() => openDetail(o)}>التفاصيل</button></td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
          </Card>
        </>
      )}

      {detail && (
        <Modal title={`اشتراك — ${detail.office.name}`} onClose={() => setDetail(null)} wide>
          <div className="grid grid-3 mb">
            <Stat label="الحالة" value={detail.sub_status === 'active' ? 'نشط' : detail.sub_status === 'expired' ? 'منتهي' : 'بدون اشتراك'} color={detail.sub_status === 'active' ? 'green' : 'red'} />
            <Stat label="تاريخ البداية" value={detail.subscription ? fmtDate(detail.subscription.start_date) : '—'} />
            <Stat label="تاريخ النهاية" value={detail.subscription ? fmtDate(detail.subscription.end_date) : '—'} />
          </div>
          {detail.subscription && (
            <div className="small muted mb">الدفع: {PAY_LBL[detail.subscription.payment_method] || detail.subscription.payment_method} • المبلغ: {fmt(detail.subscription.amount_paid)} {detail.subscription.currency} • المرجع: {detail.subscription.reference || '—'}</div>
          )}
          <button className="btn primary mb" onClick={() => setActivating({ office: detail.office })}>＋ تفعيل / تجديد اشتراك</button>

          <h3>سجل الاشتراكات</h3>
          {!detail.history?.length ? <Empty text="لا اشتراكات سابقة" /> : (
            <div className="table-wrap"><table>
              <thead><tr><th>النوع</th><th>البداية</th><th>النهاية</th><th>الدفع</th><th>المبلغ</th><th>الحالة</th><th></th></tr></thead>
              <tbody>
                {detail.history.map((s) => (
                  <tr key={s.id}>
                    <td>{s.plan_label || s.plan_months + ' شهر'}</td>
                    <td dir="ltr">{fmtDate(s.start_date)}</td>
                    <td dir="ltr">{fmtDate(s.end_date)}</td>
                    <td>{PAY_LBL[s.payment_method] || s.payment_method}</td>
                    <td>{fmt(s.amount_paid)} {s.currency}</td>
                    <td>{s.status === 'cancelled' ? <Badge color="red">موقوف</Badge> : <Badge color="green">نشط</Badge>}</td>
                    <td>{s.status === 'active' && <button className="btn sm danger" onClick={() => { api.post('/subscriptions/subscriptions/' + s.id + '/cancel').then(() => { openDetail(detail.office); load() }).catch(() => {}) }}>إيقاف</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </Modal>
      )}

      {activating && (
        <ActivateModal office={activating.office} settings={settings} onClose={() => setActivating(null)} onDone={() => { setActivating(null); openDetail(activating.office); load() }} />
      )}

      {approving && (
        <ApproveModal request={approving} onClose={() => setApproving(null)} onDone={() => { setApproving(null); load() }} />
      )}
    </div>
  )
}

function ApproveModal({ request, onClose, onDone }) {
  const [method, setMethod] = useState('cash')
  const [amount, setAmount] = useState('')
  const [currency, setCurrency] = useState('DZD')
  const [reference, setReference] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true)
    try {
      await api.post('/subscriptions/requests/' + request.id + '/approve', { payment_method: method, amount_paid: amount, currency, reference })
      onDone()
    } catch (e2) { setErr(e2.response?.data?.error || 'خطأ') } finally { setBusy(false) }
  }
  return (
    <Modal title={`تأكيد تجديد — ${request.office_name || ''}`} onClose={onClose}>
      <ErrorBox>{err}</ErrorBox>
      <div className="small muted mb">المدة المطلوبة: <b>{request.plan_label || (request.plan_months + ' شهر')}</b></div>
      <form onSubmit={submit}>
        <Field label="طريقة الدفع">
          <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
            {PAY_OPTS.map((p) => <option key={p.v} value={p.v}>{p.l}</option>)}
          </select>
        </Field>
        <div className="row">
          <Field label="المبلغ المدفوع"><input className="input" type="number" value={amount} onChange={(e) => setAmount(e.target.value)} required /></Field>
          <Field label="العملة"><input className="input" value={currency} onChange={(e) => setCurrency(e.target.value)} /></Field>
        </div>
        <Field label="رقم المرجع (اختياري)"><input className="input" dir="ltr" value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
        <div className="small muted mb">عند التأكيد تُفعّل المدة الجديدة تلقائيًا: تُضاف بعد الحالية إن كانت نشطة، أو تبدأ الآن إن كانت منتهية.</div>
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>إلغاء</button>
          <button className="btn primary" disabled={busy}>{busy ? 'انتظار…' : 'تأكيد الدفع والتفعيل'}</button>
        </div>
      </form>
    </Modal>
  )
}

function ActivateModal({ office, settings, onClose, onDone }) {
  const [months, setMonths] = useState(3)
  const [method, setMethod] = useState('cash')
  const [amount, setAmount] = useState('')
  const [currency, setCurrency] = useState('DZD')
  const [reference, setReference] = useState('')
  const [startDate, setStartDate] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const priceFor = (m) => (m === 3 ? settings.price_3m : m === 6 ? settings.price_6m : settings.price_12m)
  const defaultPrice = priceFor(months)

  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true)
    try {
      await api.post('/subscriptions/offices/' + office.id + '/activate', {
        months, payment_method: method, amount_paid: amount, currency, reference, start_date: startDate || null, price: defaultPrice || undefined
      })
      onDone()
    } catch (e2) { setErr(e2.response?.data?.error || 'خطأ') } finally { setBusy(false) }
  }

  return (
    <Modal title={`تفعيل اشتراك — ${office.name}`} onClose={onClose}>
      <ErrorBox>{err}</ErrorBox>
      <form onSubmit={submit}>
        <Field label="المدة">
          <select className="input" value={months} onChange={(e) => { const m = Number(e.target.value); setMonths(m); const pr = priceFor(m); if (pr) setAmount(String(pr)) }}>
            {PLAN_OPTS.map((p) => <option key={p.v} value={p.v}>{p.l}</option>)}
          </select>
        </Field>
        <Field label="طريقة الدفع">
          <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
            {PAY_OPTS.map((p) => <option key={p.v} value={p.v}>{p.l}</option>)}
          </select>
        </Field>
        <div className="row">
          <Field label="المبلغ المدفوع"><input className="input" type="number" value={amount} onChange={(e) => setAmount(e.target.value)} required /></Field>
          <Field label="العملة"><input className="input" value={currency} onChange={(e) => setCurrency(e.target.value)} /></Field>
        </div>
        <Field label="رقم مرجع العملية (اختياري)"><input className="input" dir="ltr" value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
        <Field label="تاريخ البداية (اختياري — يُستخدم عند عدم وجود اشتراك نشط)">
          <input className="input" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </Field>
        <div className="small muted mb">السعر المرجعي لهذه المدة: {fmt(defaultPrice || 0)} دج. عند التجديد المبكر تبدأ المدة الجديدة بعد نهاية الحالية (لا خسارة أيام).</div>
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>إلغاء</button>
          <button className="btn primary" disabled={busy}>{busy ? 'انتظار…' : 'تأكيد التفعيل'}</button>
        </div>
      </form>
    </Modal>
  )
}
