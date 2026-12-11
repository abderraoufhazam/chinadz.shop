import { useEffect, useState } from 'react'
import api from '../api'
import { useAuth } from '../AuthContext'
import { Badge, Card, Empty, ErrorBox, SuccessBox, fmt } from '../components/ui'
import { usePrices } from '../PriceContext'
import StageTracker from '../components/StageTracker'

export default function TravelerHome() {
  const { user } = useAuth()
  const { showPrices } = usePrices()
  const [tab, setTab] = useState('dash')
  const [list, setList] = useState([])
  const [claimCode, setClaimCode] = useState('')
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  const [trackFor, setTrackFor] = useState(null)

  const load = () => api.get('/shipments').then((r) => setList(r.data.shipments)).catch(() => {})
  useEffect(() => { load(); const iv = setInterval(load, 10000); return () => clearInterval(iv) }, [])

  const claim = async (e) => {
    e.preventDefault(); setErr(''); setOk('')
    try { await api.post('/shipments/claim', { traveler_code: claimCode }); setOk('تم الربط بنجاح'); setClaimCode(''); load() }
    catch (e2) { setErr(e2.response?.data?.error || 'خطأ') }
  }

  const totalFee = list.reduce((sum, s) => sum + ((s.allocations || []).reduce((x, a) => x + (Number(a.total) || 0), 0) || s.traveler_total || 0), 0)
  const totalPieces = list.reduce((sum, s) => sum + ((s.allocations || []).reduce((x, a) => x + (Number(a.pieces) || 0), 0) || s.pieces || 0), 0)

  return (
    <>
      <ErrorBox>{err}</ErrorBox>
      <SuccessBox>{ok}</SuccessBox>
      <div className="office-layout">
        <aside className="sidebar">
          <div className="side-title"><span>🧳</span> حساب المسافر</div>
          <button className={`side-item ${tab === 'dash' ? 'active' : ''}`} onClick={() => setTab('dash')}><span className="ico">📊</span> بياناتي</button>
          <button className={`side-item ${tab === 'shipments' ? 'active' : ''}`} onClick={() => setTab('shipments')}><span className="ico">📦</span> حصصي <span className="cnt">{list.length}</span></button>
          <button className={`side-item ${tab === 'link' ? 'active' : ''}`} onClick={() => setTab('link')}><span className="ico">🔗</span> ربط بكودك</button>
        </aside>

        <main className="content">
          {tab === 'dash' && (
            <>
              <div className="page-header">
                <div>
                  <h1>مرحبًا {user?.name}</h1>
                  <div className="page-sub">هذه حصصك وأجورك في ChinaDz</div>
                </div>
              </div>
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
                <div className="small muted mt">كود المسافر الخاص بك: <b dir="ltr">{user?.member_code}</b> — أعطِه لمكتب الصين.
                  <button className="btn sm" style={{ marginInlineStart: 6 }} onClick={() => { try { navigator.clipboard.writeText(user?.member_code || '') } catch {} setOk('تم نسخ كودك ✓') }}>📋 نسخ</button>
                </div>
              </Card>

              <div className="stats-row" style={{ marginTop: '1rem' }}>
                <div className="stat-box blue"><div className="stat-ico">📦</div><div><span className="stat-num">{list.length}</span><span className="stat-lbl">حصصي</span></div></div>
                <div className="stat-box amber"><div className="stat-ico">📦</div><div><span className="stat-num">{totalPieces}</span><span className="stat-lbl">إجمالي القطع</span></div></div>
                <div className="stat-box green"><div className="stat-ico">💰</div><div><span className="stat-num" style={{ fontSize: '1.2rem' }}>{showPrices ? fmt(totalFee) : '••••'}</span><span className="stat-lbl">إجمالي أجرتي</span></div></div>
              </div>

              <div className="dash-actions" style={{ marginTop: '1rem' }}>
                <button className="dash-action" onClick={() => setTab('link')}><span className="ico">🔗</span>ربط بكودك</button>
                <button className="dash-action" onClick={() => setTab('shipments')}><span className="ico">📦</span>حصصي</button>
              </div>

              <h2 className="section-title">📖 طريقة الاستخدام (4 خطوات)</h2>
              <div className="steps">
                <button className="step" onClick={() => setTab('link')}>
                  <span className="step-num">1</span>
                  <span className="step-title">أرسل كودك</span>
                  <span className="step-desc">انسخ كودك (TRV-) من الأعلى وأرسله لمكتب الصين.</span>
                </button>
                <button className="step" onClick={() => setTab('link')}>
                  <span className="step-num">2</span>
                  <span className="step-title">اربط حصتك</span>
                  <span className="step-desc">أدخل كود الحصة (TR-) الذي أعطاك إياه المكتب.</span>
                </button>
                <button className="step" onClick={() => setTab('shipments')}>
                  <span className="step-num">3</span>
                  <span className="step-title">شاهد حصتك</span>
                  <span className="step-desc">كميتك وأجرتك وسعر القطعة تظهر في «حصصي».</span>
                </button>
                <button className="step" onClick={() => setTab('shipments')}>
                  <span className="step-num">4</span>
                  <span className="step-title">حدّث التتبع</span>
                  <span className="step-desc">اضغط «تتبع» وحدّث مراحل رحلتك مرحلة بمرحلة.</span>
                </button>
              </div>
            </>
          )}

          {tab === 'shipments' && (
            <Card>
              <h2>حصصي ({list.length})</h2>
              {list.length === 0 ? <Empty text="لا حصص بعد — اربط بكودك من قائمة «ربط بكودك»" /> : (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>السلعة / الكود</th><th>الوصف</th><th>حصتي (قطع)</th><th>سعر القطعة</th><th>أجرتي</th><th></th></tr></thead>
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
                            <td className="small">{mine.map((a) => fmt(a.piece_price)).join(' • ') || '—'}</td>
                            <td className="money">{showPrices ? fmt(mine.reduce((x, a) => x + (Number(a.total) || 0), 0) || s.traveler_total || 0) : '••••'}</td>
                            <td><button className="btn sm primary" onClick={() => setTrackFor({ shipment: s, allocation: mine[0] })}>🛰 تتبع</button></td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {tab === 'link' && (
            <Card>
              <h2>ربط بكودك</h2>
              <p className="muted small">أدخل كود الحصة (TR-) أو كود المسافر (TRV-) الذي أعطاك إياه المكتب.</p>
              <form onSubmit={claim} className="flex">
                <input className="input" dir="ltr" placeholder="TR-XXXXXXXX أو TRV-XXXXXXXX" value={claimCode} onChange={(e) => setClaimCode(e.target.value.toUpperCase())} required />
                <button className="btn primary">ربط</button>
              </form>
              <div className="small muted mt">بعد الربط، ستظهر الحصة في «حصصي» ويمكنك تحديث مسارها.</div>
            </Card>
          )}
        </main>
      </div>
      {trackFor && <StageTracker shipment={trackFor.shipment} allocation={trackFor.allocation} onClose={() => setTrackFor(null)} onChanged={load} />}
    </>
  )
}
