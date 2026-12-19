import { useEffect, useState } from 'react'
import api from '../api'
import { useAuth } from '../AuthContext'
import { Card, Empty, ErrorBox, Field, Menu, Modal, SuccessBox, fmt } from '../components/ui'
import ShipmentTable from '../components/ShipmentTable'
import ShipmentTracking from '../components/ShipmentTracking'
import Invoice from '../components/Invoice'
import ShipmentDetails from '../components/ShipmentDetails'
import SignatureModal from '../components/SignatureModal'
import { usePrices } from '../PriceContext'

export default function AlgeriaOffice() {
  const { user } = useAuth()
  const { showPrices } = usePrices()
  const [tab, setTab] = useState('dash')
  const [list, setList] = useState([])
  const [travelers, setTravelers] = useState([])
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  const [trackFor, setTrackFor] = useState(null)
  const [invoiceFor, setInvoiceFor] = useState(null)
  const [detailsFor, setDetailsFor] = useState(null)
  const [damageFor, setDamageFor] = useState(null)
  const [damagedPieces, setDamagedPieces] = useState('')
  const [allocInvoice, setAllocInvoice] = useState(null)
  const [sigFor, setSigFor] = useState(null)

  const openTravelerInvoice = (s) => {
    const allocs = s.allocations || []
    if (allocs.length === 1) setAllocInvoice({ s, allocation: allocs[0] })
    else if (allocs.length > 1) setDetailsFor(s)
    else setInvoiceFor({ s, type: 'traveler' })
  }

  const load = () => {
    api.get('/shipments').then((r) => setList(r.data.shipments)).catch(() => {})
    api.get('/directory/travelers').then((r) => setTravelers(r.data.travelers)).catch(() => {})
  }
  useEffect(() => { load(); const iv = setInterval(load, 15000); return () => clearInterval(iv) }, [])

  // فتح تفاصيل شحنة عند القدوم من إشعار (?open=<id>)
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('open')
    if (id) {
      api.get('/shipments/' + id).then((r) => setDetailsFor(r.data.shipment)).catch(() => {})
      window.history.replaceState({}, '', window.location.pathname)
    }
  }, [])

  // استلام الشحنة من المسافر: يتطلب توقيع المسافر — لا يكتمل الاستلام قبل حفظه
  const openConfirmArrival = (s) => {
    setErr(''); setOk('')
    const tname = s.traveler_name || (s.allocations || [])[0]?.traveler_name || ''
    setSigFor({ shipment: s, operation: 'traveler_to_algeria', defaultName: tname })
  }
  // التسليم النهائي للزبون: يتطلب توقيع الزبون أو من ينوب عنه
  const openDeliver = (s) => {
    setErr(''); setOk('')
    setSigFor({ shipment: s, operation: 'algeria_to_customer', defaultName: s.client_name || '' })
  }
  const onSigned = (res) => {
    const op = sigFor?.operation
    setSigFor(null)
    setOk(op === 'traveler_to_algeria'
      ? 'تم استلام الشحنة في مكتب الجزائر مع إثبات توقيع المسافر ✓'
      : 'تم تسليم الشحنة للزبون مع إثبات التوقيع ✓')
    load()
  }
  const payTraveler = (id) => { setErr(''); api.post(`/shipments/${id}/pay-traveler`).then(() => { setOk('تم دفع أجرة المسافر'); load() }).catch((e) => setErr(e.response?.data?.error || 'خطأ')) }
  const submitDamage = async (e) => {
    e.preventDefault(); setErr(''); setOk('')
    try { await api.post(`/shipments/${damageFor.id}/damage`, { damaged_pieces: Number(damagedPieces) }); setOk('تم تسجيل التعويض'); setDamageFor(null); setDamagedPieces(''); load() }
    catch (e2) { setErr(e2.response?.data?.error || 'خطأ') }
  }

  const perPiecePrice = (s) => (s.original_rate != null && s.original_rate > 0) ? s.original_rate : (s.client_mode === 'per_piece' ? (s.client_rate || 0) : ((s.client_rate || 0) * (s.weight_per_piece || 0)))

  const arriving = list.filter((s) => ['assigned', 'in_transit', 'arrived'].includes(s.status))
  const done = list.filter((s) => ['delivered', 'seized', 'damaged', 'lost'].includes(s.status))

  const actions = (s) => (
    <>
      <button className="btn sm" onClick={() => setTrackFor(s)}>🛰 تتبع</button>
      <Menu items={[
        { icon: '👁', label: 'التفاصيل', onClick: () => setDetailsFor(s) },
        ...(s.status === 'arrived' ? [{ icon: '⚠️', label: 'تعويض', onClick: () => setDamageFor(s) }] : []),
        ...((s.client_total_final > 0 || s.client_total > 0) ? [{ icon: '🧾', label: 'فاتورة الزبون', onClick: () => setInvoiceFor({ s, type: 'client' }) }] : []),
        ...(s.traveler_total > 0 ? [{ icon: '🧾', label: 'فاتورة المسافر', onClick: () => setInvoiceFor({ s, type: 'traveler' }) }] : [])
      ]} />
    </>
  )

  const codeActions = (s) => (
    <div className="code-actions" onClick={(e) => e.stopPropagation()}>
      {(s.status === 'assigned' || s.status === 'in_transit') && <button className="btn sm primary" onClick={() => openConfirmArrival(s)}>📥 تم توصيل</button>}
      {(s.status === 'arrived' || s.status === 'delivered') && <button className="btn sm" onClick={() => openTravelerInvoice(s)}>🧾 فاتورة المسافر</button>}
      {s.status === 'arrived' && <button className="btn sm green" onClick={() => openDeliver(s)}>✅ تسليم للزبون</button>}
      {s.status === 'arrived' && s.traveler_total > 0 && !s.paid_traveler && <button className="btn sm" onClick={() => payTraveler(s.id)}>💵 دفع أجرة المسافر</button>}
    </div>
  )

  return (
    <>
      <ErrorBox>{err}</ErrorBox>
      <SuccessBox>{ok}</SuccessBox>
      <div className="office-layout">
        <aside className="sidebar">
          <div className="side-title"><span>🏢</span> مكتب الجزائر</div>
          <button className={`side-item ${tab === 'dash' ? 'active' : ''}`} onClick={() => setTab('dash')}><span className="ico">📊</span> اللوحة</button>
          <button className={`side-item ${tab === 'arriving' ? 'active' : ''}`} onClick={() => setTab('arriving')}><span className="ico">📥</span> شحنات قادمة <span className="cnt">{arriving.length}</span></button>
          <button className={`side-item ${tab === 'done' ? 'active' : ''}`} onClick={() => setTab('done')}><span className="ico">✅</span> أرشيف التسليم <span className="cnt">{done.length}</span></button>
          <button className={`side-item ${tab === 'travelers' ? 'active' : ''}`} onClick={() => setTab('travelers')}><span className="ico">🧳</span> المسافرون <span className="cnt">{travelers.length}</span></button>
          <div className="side-logo">
            {user?.office?.logo
              ? <img src={user.office.logo} alt="شعار المكتب" />
              : <div className="side-logo-fallback">CD</div>}
            <div className="side-logo-name">{user?.office?.name || 'ChinaDz'}</div>
          </div>
        </aside>

        <main className="content">
          {tab === 'dash' && (
            <>
              <div className="page-header">
                <div>
                  <h1>لوحة المكتب</h1>
                  <div className="page-sub">نظرة عامة على شحنات مكتب الجزائر</div>
                </div>
              </div>
              <div className="stats-row">
                <div className="stat-box blue"><div className="stat-ico">📥</div><div><span className="stat-num">{arriving.length}</span><span className="stat-lbl">شحنات قادمة</span></div></div>
                <div className="stat-box green"><div className="stat-ico">✅</div><div><span className="stat-num">{done.length}</span><span className="stat-lbl">مسلّمة</span></div></div>
                <div className="stat-box amber"><div className="stat-ico">🧳</div><div><span className="stat-num">{travelers.length}</span><span className="stat-lbl">المسافرون</span></div></div>
              </div>
              <h2 className="section-title">📖 طريقة الاستخدام (4 خطوات)</h2>
              <div className="steps">
                <button className="step" onClick={() => setTab('arriving')}>
                  <span className="step-num">1</span>
                  <span className="step-title">شاهد القادمة</span>
                  <span className="step-desc">الشحنات الموجّهة إليك تظهر في «شحنات قادمة» مع حصص المسافرين.</span>
                </button>
                <button className="step" onClick={() => setTab('arriving')}>
                  <span className="step-num">2</span>
                  <span className="step-title">أكّد الاستلام</span>
                  <span className="step-desc">عند وصول المسافر اضغط «تم توصيل» ووقّع المسافر على هاتفك أو عبر QR لإكمال الاستلام.</span>
                </button>
                <button className="step" onClick={() => setTab('arriving')}>
                  <span className="step-num">3</span>
                  <span className="step-title">ادفع وعوّض</span>
                  <span className="step-desc">ادفع أجرة المسافر أو سجّل التعويض عند إتلاف قطع.</span>
                </button>
                <button className="step" onClick={() => setTab('done')}>
                  <span className="step-num">4</span>
                  <span className="step-title">سلّم للزبون</span>
                  <span className="step-desc">«تسليم للزبون» يتطلب توقيع الزبون (أو من ينوب عنه) ثم يكمل العمل وينقله إلى الأرشيف.</span>
                </button>
              </div>
              <h2 className="section-title">🕒 أحدث الشحنات القادمة</h2>
              <Card>
                {arriving.length === 0 ? <Empty text="لا شحنات قادمة حاليًا" /> : <ShipmentTable rows={arriving.slice(0, 6)} actions={actions} codeActions={codeActions} onRowClick={(s) => setDetailsFor(s)} />}
              </Card>
            </>
          )}

          {tab === 'arriving' && (
            <Card>
              <h2>شحنات قادمة ({arriving.length})</h2>
              {arriving.length === 0 ? <Empty text="لا شحنات قادمة حاليًا" /> : <ShipmentTable rows={arriving} actions={actions} codeActions={codeActions} onRowClick={(s) => setDetailsFor(s)} />}
            </Card>
          )}

          {tab === 'done' && (
            <Card>
              <h2>أرشيف التسليم ({done.length})</h2>
              {done.length === 0 ? <Empty text="لا شيء بعد" /> : <ShipmentTable rows={done} actions={actions} codeActions={codeActions} onRowClick={(s) => setDetailsFor(s)} />}
            </Card>
          )}

          {tab === 'travelers' && (
            <Card>
              <h2>المسافرون ({travelers.length})</h2>
              {travelers.length === 0 ? <Empty text="لا مسافرين بعد" /> : (
                <div className="table-wrap"><table>
                  <thead><tr><th>الاسم</th><th>هاتف الصين</th><th>هاتف الجزائر</th><th>الجواز</th><th>الولاية</th><th>البلدية</th></tr></thead>
                  <tbody>
                    {travelers.map((t) => (
                      <tr key={t.id}><td><b>{t.name}</b></td><td dir="ltr">{t.phone_china || '—'}</td><td dir="ltr">{t.phone_algeria || '—'}</td><td dir="ltr">{t.passport || '—'}</td><td>{t.wilaya || '—'}</td><td>{t.commune || '—'}</td></tr>
                    ))}
                  </tbody>
                </table></div>
              )}
            </Card>
          )}
        </main>
      </div>

      {damageFor && (
        <Modal title={`تعويض — ${damageFor.code}`} onClose={() => setDamageFor(null)}>
          <ErrorBox>{err}</ErrorBox>
          <form onSubmit={submitDamage}>
            <div className="small muted mb">سعر القطعة الواحدة: <b>{showPrices ? fmt(perPiecePrice(damageFor)) : '••••'}</b></div>
            <Field label="كم قطعة اتلفت؟"><input className="input" type="number" value={damagedPieces} onChange={(e) => setDamagedPieces(e.target.value)} required /></Field>
            {Number(damagedPieces) > 0 && <div className="small mb">المبلغ الإجمالي للتعويض: <b className="money">{showPrices ? fmt(Number(damagedPieces) * perPiecePrice(damageFor)) : '••••'}</b></div>}
            <div className="small muted mb">⚠ يدفع هذا المبلغ المسافر لأنه من قام بإتلافها.</div>
            <div className="modal-actions">
              <button type="button" className="btn" onClick={() => setDamageFor(null)}>إلغاء</button>
              <button className="btn primary">تأكيد التعويض</button>
            </div>
          </form>
        </Modal>
      )}

      {trackFor && <ShipmentTracking shipment={trackFor} onClose={() => setTrackFor(null)} />}
      {invoiceFor && <Invoice shipment={invoiceFor.s} type={invoiceFor.type} onClose={() => setInvoiceFor(null)} />}
      {allocInvoice && <Invoice shipment={allocInvoice.s} allocation={allocInvoice.allocation} type="traveler" onClose={() => setAllocInvoice(null)} />}
      {detailsFor && (
        <ShipmentDetails
          shipment={detailsFor}
          onClose={() => setDetailsFor(null)}
          onTrack={() => { setTrackFor(detailsFor); setDetailsFor(null) }}
          onInvoice={(type) => { setInvoiceFor({ s: detailsFor, type }); setDetailsFor(null) }}
          onAllocStatus={(aid, status) => { api.post(`/shipments/${detailsFor.id}/allocations/${aid}/status`, { status }).then(() => { load(); setDetailsFor(null) }).catch(() => {}) }}
        />
      )}
      {sigFor && (
        <SignatureModal
          shipment={sigFor.shipment}
          operation={sigFor.operation}
          defaultName={sigFor.defaultName}
          onClose={() => setSigFor(null)}
          onSuccess={onSigned}
        />
      )}
    </>
  )
}
