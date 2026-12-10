import { useEffect, useState } from 'react'
import api from '../api'
import { useAuth } from '../AuthContext'
import { Badge, Card, Empty, ErrorBox, SuccessBox, fmt } from '../components/ui'
import { usePrices } from '../PriceContext'
import StageTracker from '../components/StageTracker'

export default function TravelerHome() {
  const { user } = useAuth()
  const { showPrices } = usePrices()
  const [list, setList] = useState([])
  const [claimCode, setClaimCode] = useState('')
  const [allocCode, setAllocCode] = useState('')
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  const [trackFor, setTrackFor] = useState(null)

  const load = () => api.get('/shipments').then((r) => setList(r.data.shipments)).catch(() => {})
  useEffect(() => { load() }, [])

  const claim = async (e) => {
    e.preventDefault(); setErr(''); setOk('')
    try { await api.post('/shipments/claim', { traveler_code: claimCode }); setOk('تم ربط الشحنة بحسابك'); setClaimCode(''); load() }
    catch (e2) { setErr(e2.response?.data?.error || 'خطأ') }
  }

  const claimAlloc = async (e) => {
    e.preventDefault(); setErr(''); setOk('')
    try { await api.post('/shipments/claim-allocation', { code: allocCode }); setOk('تم ربط الحصة بحسابك'); setAllocCode(''); load() }
    catch (e2) { setErr(e2.response?.data?.error || 'خطأ') }
  }

  const setAllocStatus = (sid, aid, status) => {
    api.post(`/shipments/${sid}/allocations/${aid}/status`, { status }).then(load).catch(() => {})
  }

  return (
    <>
      <h1>حساب المسافر</h1>

      <Card>
        <div className="between">
          <h2 style={{ margin: 0 }}>بياناتي</h2>
          <Badge color="blue" dir="ltr">{user?.member_code}</Badge>
        </div>
        <div className="grid grid-2 mt" style={{ fontSize: '0.92rem' }}>
          <div>الاسم: <b>{user?.name || '—'}</b></div>
          <div>رقم الجواز: <b dir="ltr">{user?.passport || '—'}</b></div>
          <div>الهاتف: <b dir="ltr">{user?.phone || '—'}</b></div>
          <div>البريد: <b dir="ltr">{user?.email || '—'}</b></div>
        </div>
        <div className="small muted mt">كود المسافر الخاص بك: <b dir="ltr">{user?.member_code}</b> — احتفظ به.</div>
      </Card>

      <div className="grid grid-2" style={{ marginTop: '0.8rem' }}>
        <Card>
          <h2>ربط حصة بكودها</h2>
          <p className="muted small">أدخل كود الحصة الذي أعطاك إياه المكتب (يبدأ بـ TR-).</p>
          <form onSubmit={claimAlloc} className="flex">
            <input className="input" dir="ltr" placeholder="TR-XXXXXXXX" value={allocCode} onChange={(e) => setAllocCode(e.target.value.toUpperCase())} required />
            <button className="btn primary">ربط الحصة</button>
          </form>
        </Card>
        <Card>
          <h2>ربط شحنة بكود المسافر</h2>
          <p className="muted small">أدخل كودك الذي يبدأ بـ TRV-.</p>
          <form onSubmit={claim} className="flex">
            <input className="input" dir="ltr" placeholder="TRV-XXXXXXXX" value={claimCode} onChange={(e) => setClaimCode(e.target.value.toUpperCase())} required />
            <button className="btn primary">ربط</button>
          </form>
        </Card>
      </div>

      <ErrorBox>{err}</ErrorBox>
      <SuccessBox>{ok}</SuccessBox>

      <Card style={{ marginTop: '0.8rem' }}>
        <h2>حصصي ({list.length})</h2>
        {list.length === 0 ? <Empty text="لا حصص بعد — اربط حصة بكودها أعلاه" /> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>السلعة / الكود</th><th>الوصف</th><th>حصتي (قطع)</th><th>أجرتي</th><th>حالة التتبع</th><th></th></tr></thead>
              <tbody>
                {list.map((s) => {
                  const mine = s.allocations || []
                  return (
                    <tr key={s.id}>
                      <td>
                        <b>{s.code}</b>
                        {mine.map((a) => <div key={a.id} className="code-chip" dir="ltr" style={{ marginTop: 3 }}>{a.code}</div>)}
                      </td>
                      <td>{s.description || '—'}</td>
                      <td>{mine.reduce((x, a) => x + (Number(a.pieces) || 0), 0) || s.pieces || '—'}</td>
                      <td className="money">{showPrices ? fmt(mine.reduce((x, a) => x + (Number(a.total) || 0), 0) || s.traveler_total || 0) : '••••'}</td>
                      <td>
                        {mine.length ? mine.map((a) => (
                          <select key={a.id} className="input alloc-status" value={a.status} onChange={(e) => setAllocStatus(s.id, a.id, e.target.value)}>
                            <option value="assigned">مُسندة</option>
                            <option value="in_transit">في الطريق</option>
                            <option value="arrived">وصلت</option>
                            <option value="delivered">مسلّمة</option>
                          </select>
                        )) : s.status_label}
                      </td>
                      <td><button className="btn sm primary" onClick={() => setTrackFor({ shipment: s, allocation: mine[0] })}>التتبع</button></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {trackFor && <StageTracker shipment={trackFor.shipment} allocation={trackFor.allocation} onClose={() => setTrackFor(null)} onChanged={load} />}
    </>
  )
}
