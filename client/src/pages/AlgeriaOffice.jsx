import { useEffect, useState } from 'react'
import api from '../api'
import { Card, Empty, ErrorBox, Field, Modal, SuccessBox, fmt } from '../components/ui'
import ShipmentTable from '../components/ShipmentTable'
import StageTracker from '../components/StageTracker'
import Invoice from '../components/Invoice'
import ShipmentDetails from '../components/ShipmentDetails'
import { usePrices } from '../PriceContext'

export default function AlgeriaOffice() {
  const { showPrices } = usePrices()
  const [list, setList] = useState([])
  const [travelers, setTravelers] = useState([])
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  const [trackFor, setTrackFor] = useState(null)
  const [invoiceFor, setInvoiceFor] = useState(null)
  const [detailsFor, setDetailsFor] = useState(null)
  const [damageFor, setDamageFor] = useState(null)
  const [damagedPieces, setDamagedPieces] = useState('')

  const load = () => {
    api.get('/shipments').then((r) => setList(r.data.shipments)).catch(() => {})
    api.get('/directory/travelers').then((r) => setTravelers(r.data.travelers)).catch(() => {})
  }
  useEffect(() => { load() }, [])

  const confirmArrival = (id) => { setErr(''); api.post(`/shipments/${id}/confirm-arrival`).then(() => { setOk('تم تأكيد التسليم'); load() }).catch((e) => setErr(e.response?.data?.error || 'خطأ')) }
  const payTraveler = (id) => { setErr(''); api.post(`/shipments/${id}/pay-traveler`).then(() => { setOk('تم دفع أجرة المسافر'); load() }).catch((e) => setErr(e.response?.data?.error || 'خطأ')) }
  const deliver = (id) => { setErr(''); api.post(`/shipments/${id}/deliver`).then(() => { setOk('تم التسليم وتحصيل المبلغ'); load() }).catch((e) => setErr(e.response?.data?.error || 'خطأ')) }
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
      <button className="btn sm" onClick={() => setTrackFor(s)}>تتبع</button>
      {(s.client_total_final > 0 || s.client_total > 0) && <button className="btn sm" onClick={() => setInvoiceFor({ s, type: 'client' })}>فاتورة الزبون</button>}
      {s.traveler_total > 0 && <button className="btn sm" onClick={() => setInvoiceFor({ s, type: 'traveler' })}>فاتورة المسافر</button>}
      {(s.status === 'assigned' || s.status === 'in_transit') && <button className="btn sm primary" onClick={() => confirmArrival(s.id)}>تم توصيل</button>}
      {s.status === 'arrived' && (
        <>
          {s.traveler_total > 0 && !s.paid_traveler && <button className="btn sm" onClick={() => payTraveler(s.id)}>دفع أجرة المسافر</button>}
          <button className="btn sm" onClick={() => setDamageFor(s)}>تعويض</button>
          <button className="btn sm green" onClick={() => deliver(s.id)}>تسليم للزبون</button>
        </>
      )}
      {s.status === 'delivered' && (
        <span className="small muted">{s.paid_traveler ? '✓ المسافر' : ''} {s.paid_client ? '✓ الزبون' : ''}{s.damaged_pieces ? ` • تعويض: ${fmt(s.damage_total)}` : ''}</span>
      )}
    </>
  )

  return (
    <>
      <div className="between mb"><h1>مكتب الجزائر</h1></div>
      <ErrorBox>{err}</ErrorBox>
      <SuccessBox>{ok}</SuccessBox>

      <Card>
        <h2>شحنات قادمة ({arriving.length})</h2>
        {arriving.length === 0 ? <Empty text="لا شحنات قادمة حاليًا" /> : <ShipmentTable rows={arriving} actions={actions} onRowClick={(s) => setDetailsFor(s)} />}
      </Card>

      <Card style={{ marginTop: '0.8rem' }}>
        <h2>أرشيف التسليم ({done.length})</h2>
        {done.length === 0 ? <Empty text="لا شيء بعد" /> : <ShipmentTable rows={done} actions={actions} onRowClick={(s) => setDetailsFor(s)} />}
      </Card>

      <Card style={{ marginTop: '0.8rem' }}>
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

      {trackFor && <StageTracker shipment={trackFor} onClose={() => setTrackFor(null)} onChanged={load} readOnly />}
      {invoiceFor && <Invoice shipment={invoiceFor.s} type={invoiceFor.type} onClose={() => setInvoiceFor(null)} />}
      {detailsFor && (
        <ShipmentDetails
          shipment={detailsFor}
          onClose={() => setDetailsFor(null)}
          onTrack={() => { setTrackFor(detailsFor); setDetailsFor(null) }}
          onInvoice={(type) => { setInvoiceFor({ s: detailsFor, type }); setDetailsFor(null) }}
        />
      )}
    </>
  )
}
