import { useEffect, useState } from 'react'
import api from '../api'
import { useAuth } from '../AuthContext'
import { Badge, Card, Empty, ErrorBox, SuccessBox, fmt } from '../components/ui'
import { usePrices } from '../PriceContext'
import StageTracker from '../components/StageTracker'

function Stars({ n }) {
  return <span className="stars" dir="ltr">{'★'.repeat(n)}{'☆'.repeat(5 - n)}</span>
}

export default function TravelerHome() {
  const { user } = useAuth()
  const { showPrices } = usePrices()
  const [tab, setTab] = useState('dash')
  const [list, setList] = useState([])
  const [history, setHistory] = useState([])
  const [profile, setProfile] = useState(null)
  const [notifs, setNotifs] = useState([])
  const [unread, setUnread] = useState(0)
  const [showNotifs, setShowNotifs] = useState(false)
  const [claimCode, setClaimCode] = useState('')
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  const [trackFor, setTrackFor] = useState(null)

  const load = () => {
    api.get('/shipments').then((r) => setList(r.data.shipments || [])).catch(() => {})
    api.get('/shipments?status=delivered').then((r) => setHistory(r.data.shipments || [])).catch(() => {})
    api.get('/traveler/profile').then((r) => setProfile(r.data)).catch(() => {})
    api.get('/traveler/notifications').then((r) => { setNotifs(r.data.notifications || []); setUnread(r.data.unread || 0) }).catch(() => {})
  }
  useEffect(() => { load(); const iv = setInterval(load, 10000); return () => clearInterval(iv) }, [])

  const claim = async (e) => {
    e.preventDefault(); setErr(''); setOk('')
    try { await api.post('/shipments/claim', { traveler_code: claimCode }); setOk('تم الربط بنجاح'); setClaimCode(''); load() }
    catch (e2) { setErr(e2.response?.data?.error || 'خطأ') }
  }
  const markAll = () => api.post('/traveler/notifications/read-all').then(load)

  const allocs = list.flatMap((s) => (s.allocations || []).map((a) => ({ ...a, shipment: s })))
  const delivered = allocs.filter((a) => a.status === 'delivered' || a.shipment.status === 'delivered').length
  const arrived = allocs.filter((a) => (a.stages || []).find((st) => st.stage === 'arrived_office')?.status === 'done').length
  const notStarted = allocs.filter((a) => !(a.stages || []).some((st) => st.status === 'done')).length
  const inTransit = allocs.length - delivered - notStarted
  const totalFee = list.reduce((sum, s) => sum + ((s.allocations || []).reduce((x, a) => x + (Number(a.total) || 0), 0) || s.traveler_total || 0), 0)

  return (
    <>
      <ErrorBox>{err}</ErrorBox>
      <SuccessBox>{ok}</SuccessBox>
      <div className="office-layout">
        <aside className="sidebar">
          <div className="side-title"><span>🧳</span> حساب المسافر</div>
          <button className={`side-item ${tab === 'dash' ? 'active' : ''}`} onClick={() => setTab('dash')}><span className="ico">📊</span> بياناتي</button>
          <button className={`side-item ${tab === 'shipments' ? 'active' : ''}`} onClick={() => setTab('shipments')}><span className="ico">📦</span> حصصي <span className="cnt">{list.length}</span></button>
          <button className={`side-item ${tab === 'history' ? 'active' : ''}`} onClick={() => setTab('history')}><span className="ico">✅</span> سجل المكتملة <span className="cnt">{history.length}</span></button>
          <button className={`side-item ${tab === 'link' ? 'active' : ''}`} onClick={() => setTab('link')}><span className="ico">🔗</span> ربط بكودك</button>
        </aside>

        <main className="content">
          {tab === 'dash' && (
            <>
              <div className="page-header">
                <div><h1>مرحبًا {user?.name}</h1><div className="page-sub">لوحة مسافر ChinaDz</div></div>
                <div className="notif-wrap">
                  <button className="btn ghost sm" onClick={() => setShowNotifs((v) => !v)}>🔔{unread > 0 && <span className="notif-badge">{unread}</span>}</button>
                  {showNotifs && (
                    <div className="notif-menu">
                      <div className="notif-head"><b>الإشعارات</b><button className="btn sm" onClick={markAll}>تحديد الكل</button></div>
                      {notifs.length === 0 ? <div className="small muted" style={{ padding: '1rem', textAlign: 'center' }}>لا إشعارات</div> : notifs.map((n) => (
                        <div key={n.id} className={`notif-item ${n.read ? '' : 'unread'}`}>
                          <div className="notif-title">{n.title}</div>
                          <div className="small muted">{n.body}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="stats-row">
                <div className="stat-box blue"><div className="stat-ico">📦</div><div><span className="stat-num">{allocs.length}</span><span className="stat-lbl">إجمالي حصصي</span></div></div>
                <div className="stat-box amber"><div className="stat-ico">⏳</div><div><span className="stat-num">{notStarted}</span><span className="stat-lbl">لم تبدأ</span></div></div>
                <div className="stat-box purple"><div className="stat-ico">🚚</div><div><span className="stat-num">{inTransit}</span><span className="stat-lbl">قيد النقل</span></div></div>
                <div className="stat-box cyan"><div className="stat-ico">🛬</div><div><span className="stat-num">{arrived}</span><span className="stat-lbl">وصلت الجزائر</span></div></div>
                <div className="stat-box green"><div className="stat-ico">✅</div><div><span className="stat-num">{delivered}</span><span className="stat-lbl">سلّمت</span></div></div>
              </div>

              <Card style={{ marginTop: '1rem' }}>
                <div className="between"><h2 style={{ margin: 0 }}>بياناتي</h2><Badge color="blue" dir="ltr">{user?.member_code}</Badge></div>
                <div className="grid grid-2 mt" style={{ fontSize: '0.92rem' }}>
                  <div>الاسم: <b>{user?.name || '—'}</b></div>
                  <div>الهاتف: <b dir="ltr">{user?.phone || '—'}</b></div>
                  <div>عدد الشحنات: <b>{profile?.total || 0}</b></div>
                  <div>المسلّمة: <b>{profile?.delivered || 0}</b></div>
                  <div>التقييم: <b>{profile ? <Stars n={Math.round(profile.rating_avg)} /> : '—'} ({profile?.rating_count || 0} تقييم)</b></div>
                </div>
                <div className="small muted mt">كودك: <b dir="ltr">{user?.member_code}</b>
                  <button className="btn sm" style={{ marginInlineStart: 6 }} onClick={() => { try { navigator.clipboard.writeText(user?.member_code || '') } catch {} setOk('تم نسخ كودك ✓') }}>📋 نسخ</button>
                </div>
              </Card>

              <div className="dash-actions" style={{ marginTop: '1rem' }}>
                <button className="dash-action" onClick={() => setTab('link')}><span className="ico">🔗</span>ربط بكودك</button>
                <button className="dash-action" onClick={() => setTab('shipments')}><span className="ico">📦</span>حصصي</button>
                <button className="dash-action" onClick={() => setTab('history')}><span className="ico">✅</span>السجل</button>
              </div>
            </>
          )}

          {tab === 'shipments' && (
            <Card>
              <h2>حصصي ({list.length})</h2>
              {list.length === 0 ? <Empty text="لا حصص بعد — اربط بكودك من قائمة «ربط بكودك»" /> : (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>السلعة / الكود</th><th>الوصف</th><th>الرحلة</th><th>حالتي</th><th></th></tr></thead>
                    <tbody>
                      {list.map((s) => {
                        const mine = s.allocations || []
                        return (
                          <tr key={s.id}>
                            <td><b>{s.code}</b>{mine.map((a) => <div key={a.id} className="code-chip" dir="ltr" style={{ marginTop: 3 }}>{a.code}</div>)}</td>
                            <td>{s.description || '—'}</td>
                            <td dir="ltr">{s.traveler_departure_date || mine[0]?.traveler_departure_date || '—'}</td>
                            <td>{mine.length ? <Badge color="blue">{mine[0].status_label || 'assigned'}</Badge> : '—'}</td>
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

          {tab === 'history' && (
            <Card>
              <h2>الشحنات المكتملة ({history.length})</h2>
              {history.length === 0 ? <Empty text="لا شحنات مكتملة بعد" /> : (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>الكود</th><th>الوصف</th><th>آخر تحديث</th><th></th></tr></thead>
                    <tbody>{history.map((s) => (
                      <tr key={s.id}><td><Badge color="green" dir="ltr">{s.code}</Badge></td><td>{s.description || '—'}</td><td dir="ltr">{s.updated_at ? new Date(s.updated_at).toLocaleDateString('ar-DZ') : '—'}</td><td><button className="btn sm" onClick={() => setTrackFor({ shipment: s, allocation: (s.allocations || [])[0] })}>عرض</button></td></tr>
                    ))}</tbody>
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
