import { useEffect, useState } from 'react'
import api from '../api'
import { useAuth } from '../AuthContext'
import { Badge, Card, Empty, ErrorBox, Field, Menu, Modal, SuccessBox, fmt } from '../components/ui'
import Pagination from '../components/Pagination'
import ShipmentTable from '../components/ShipmentTable'
import StageTracker from '../components/StageTracker'
import ShipmentTracking from '../components/ShipmentTracking'
import WilayaCommune from '../components/WilayaCommune'
import Invoice from '../components/Invoice'
import ShipmentDetails from '../components/ShipmentDetails'
import Allocations from '../components/Allocations'
import SignatureModal from '../components/SignatureModal'
import SubscriptionInfo from '../components/SubscriptionInfo'
import { buildSummaryHtml, buildBackupJson, downloadFile } from '../report'

const EMPTY_GOODS = { client_code: '', description: '', pieces: '', weight_per_piece: '', client_mode: 'per_piece', client_rate: '', original_rate: '' }
const EMPTY_CLIENT = { name: '', phone: '', national_id: '', wilaya: '', commune: '' }
const EMPTY_TRAVELER = { name: '', phone_china: '', phone_algeria: '', passport: '', passport_photo: null, wilaya: '', commune: '', neighborhood: '', traveler_code: '' }
const EMPTY_DELIVER = { traveler_id: '', traveler_mode: 'per_kg', traveler_rate: '', algeria_office_user_id: '' }

export default function ChinaOffice() {
  const { user, setUser } = useAuth()
  const [tab, setTab] = useState('dash')
  const [list, setList] = useState([])
  const [clients, setClients] = useState([])
  const [travelers, setTravelers] = useState([])
  const [showGoods, setShowGoods] = useState(false)
  const [showClient, setShowClient] = useState(false)
  const [showTraveler, setShowTraveler] = useState(false)
  const [deliverFor, setDeliverFor] = useState(null)
  const [result, setResult] = useState(null)
  const [trackFor, setTrackFor] = useState(null)
  const [invoiceFor, setInvoiceFor] = useState(null)
  const [detailsFor, setDetailsFor] = useState(null)
  const [editingClient, setEditingClient] = useState(null)
  const [editingTraveler, setEditingTraveler] = useState(null)
  const [travelerPreview, setTravelerPreview] = useState(null)
  const [aoEdit, setAoEdit] = useState(null)
  const [aoEditForm, setAoEditForm] = useState({ name: '', password: '' })
  const [goodsEdit, setGoodsEdit] = useState(null)
  const [allocFor, setAllocFor] = useState(null)
  const [sigFor, setSigFor] = useState(null)
  const [goodsFilter, setGoodsFilter] = useState('all')
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(50)
  const [totals, setTotals] = useState({ goods: 0, clients: 0, travelers: 0 })
  const [counts, setCounts] = useState({ all: 0, office: 0, transit: 0, done: 0 })
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  const [goods, setGoods] = useState(EMPTY_GOODS)
  const [foundClient, setFoundClient] = useState(null)
  const [client, setClient] = useState(EMPTY_CLIENT)
  const [clientResult, setClientResult] = useState(null)
  const [traveler, setTraveler] = useState(EMPTY_TRAVELER)
  const [deliver, setDeliver] = useState(EMPTY_DELIVER)
  const [algeriaOffices, setAlgeriaOffices] = useState([])
  const [aoForm, setAoForm] = useState({ name: '', password: '' })

  const load = () => {
    const params = { q: search || undefined, page, limit }
    api.get('/shipments', { params }).then((r) => { setList(r.data.shipments || []); setTotals((x) => ({ ...x, goods: r.data.total || 0 })); setCounts(r.data.counts || { all: 0, office: 0, transit: 0, done: 0 }) }).catch(() => {})
    api.get('/directory/clients', { params }).then((r) => { setClients(r.data.clients || []); setTotals((x) => ({ ...x, clients: r.data.total || 0 })) }).catch(() => {})
    api.get('/directory/travelers', { params }).then((r) => { setTravelers(r.data.travelers || []); setTotals((x) => ({ ...x, travelers: r.data.total || 0 })) }).catch(() => {})
    api.get('/directory/algeria-office').then((r) => setAlgeriaOffices(r.data.offices)).catch(() => {})
  }
  useEffect(() => { load(); const iv = setInterval(load, 15000); return () => clearInterval(iv) }, [search, page, limit])

  // Debounce البحث (400ms)
  useEffect(() => { const t = setTimeout(() => { setSearch(searchInput); setPage(1) }, 400); return () => clearTimeout(t) }, [searchInput])

  // فتح تفاصيل شحنة عند القدوم من إشعار (?open=<id>)
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('open')
    if (id) {
      api.get('/shipments/' + id).then((r) => setDetailsFor(r.data.shipment)).catch(() => {})
      window.history.replaceState({}, '', window.location.pathname)
    }
  }, [])

  const onTravPassport = (e) => {
    const f = e.target.files[0]
    if (!f) return
    const r = new FileReader()
    r.onload = () => setTraveler((t) => ({ ...t, passport_photo: r.result }))
    r.readAsDataURL(f)
  }

  const lookupClient = async (code) => {
    if (code.length !== 4) { setFoundClient(null); return }
    try { const r = await api.get(`/directory/clients/${code}`); setFoundClient(r.data.client) }
    catch { setFoundClient(null) }
  }

  const submitGoods = async (e) => {
    e.preventDefault(); setErr(''); setOk('')
    try {
      await api.post('/shipments', { client_code: goods.client_code, description: goods.description, pieces: goods.pieces || null, weight_per_piece: goods.weight_per_piece || null, client_mode: goods.client_mode, client_rate: Number(goods.client_rate) || 0, original_rate: Number(goods.original_rate) || 0 })
      setOk('تمت إضافة السلعة'); setShowGoods(false); setGoods(EMPTY_GOODS); setFoundClient(null); load()
    } catch (e2) { setErr(e2.response?.data?.error || 'خطأ') }
  }

  const submitClient = async (e) => {
    e.preventDefault(); setErr(''); setOk('')
    try {
      if (editingClient) {
        await api.put(`/directory/clients/${editingClient}`, client)
        setOk('تم تعديل الزبون')
      } else {
        const r = await api.post('/directory/clients', client)
        setClientResult(r.data.client)
      }
      setShowClient(false); setClient(EMPTY_CLIENT); setEditingClient(null); load()
    } catch (e2) { setErr(e2.response?.data?.error || 'خطأ') }
  }

  const submitTraveler = async (e) => {
    e.preventDefault(); setErr(''); setOk('')
    try {
      if (editingTraveler) {
        await api.put(`/directory/travelers/${editingTraveler}`, traveler)
        setOk('تم تعديل المسافر')
      } else {
        await api.post('/directory/travelers', { traveler_code: traveler.traveler_code })
        setOk('تمت إضافة المسافر')
      }
      setShowTraveler(false); setTraveler(EMPTY_TRAVELER); setTravelerPreview(null); setEditingTraveler(null); load()
    } catch (e2) { setErr(e2.response?.data?.error || 'خطأ') }
  }

  const lookupTraveler = async () => {
    setErr(''); setOk('')
    if (!traveler.traveler_code) return setErr('أدخل كود المسافر أولًا')
    try {
      const r = await api.get(`/directory/traveler-lookup?code=${encodeURIComponent(traveler.traveler_code)}`)
      setTravelerPreview(r.data.traveler)
      setOk('تم العثور على المسافر — أكّد الإضافة')
    } catch (e2) { setTravelerPreview(null); setErr(e2.response?.data?.error || 'الكود غير موجود') }
  }

  // تسليم السلعة للمسافر: لا يكتمل إلا بعد توقيع المسافر (هاتف الموظف أو QR)
  const submitDeliver = (e) => {
    e.preventDefault(); setErr(''); setOk('')
    const t = travelers.find((x) => x.id === deliver.traveler_id)
    setSigFor({
      shipment: deliverFor,
      operation: 'china_to_traveler',
      payload: {
        kind: 'direct',
        traveler_id: deliver.traveler_id,
        traveler_mode: deliver.traveler_mode,
        traveler_rate: Number(deliver.traveler_rate) || 0,
        algeria_office_user_id: deliver.algeria_office_user_id || null
      },
      defaultName: t?.name || ''
    })
  }
  const onDeliverSigned = (res) => {
    setSigFor(null); setDeliverFor(null); setDeliver(EMPTY_DELIVER)
    if (res?.shipment) setResult(res.shipment)
    setOk('تم حفظ توقيع المسافر وإكمال تسليم الشحنة')
    load()
  }

  const submitAo = async (e) => {
    e.preventDefault(); setErr(''); setOk('')
    try {
      await api.post('/directory/algeria-office', aoForm)
      setOk('تم إرسال طلب المكتب الجزائري — بانتظار موافقة الإدارة'); setAoForm({ name: '', password: '' }); load()
    } catch (e2) { setErr(e2.response?.data?.error || 'خطأ') }
  }

  const setStatus = (id, status) => api.post(`/shipments/${id}/status`, { status }).then(load).catch(() => {})
  const removeAo = (id) => { if (window.confirm('حذف هذا المكتب الجزائري؟')) api.delete(`/directory/algeria-office/${id}`).then(load).catch(() => {}) }
  const submitAoEdit = async (e) => {
    e.preventDefault(); setErr(''); setOk('')
    try { await api.put(`/directory/algeria-office/${aoEdit.id}`, aoEditForm); setOk('تم تعديل المكتب'); setAoEdit(null); load() }
    catch (e2) { setErr(e2.response?.data?.error || 'خطأ') }
  }
  const submitGoodsEdit = async (e) => {
    e.preventDefault(); setErr(''); setOk('')
    try {
      await api.put(`/shipments/${goodsEdit.id}`, { description: goodsEdit.description, pieces: goodsEdit.pieces || null, weight_per_piece: goodsEdit.weight_per_piece || null, client_mode: goodsEdit.client_mode, client_rate: Number(goodsEdit.client_rate) || 0, original_rate: Number(goodsEdit.original_rate) || 0 })
      setOk('تم تعديل السلعة'); setGoodsEdit(null); load()
    } catch (e2) { setErr(e2.response?.data?.error || 'خطأ') }
  }
  const removeShipment = (id) => { if (window.confirm('حذف الشحنة؟')) api.delete(`/shipments/${id}`).then(load).catch(() => {}) }
  const removeClient = (id) => { if (window.confirm('حذف الزبون؟')) api.delete(`/directory/clients/${id}`).then(load).catch(() => {}) }
  const removeTraveler = (id) => { if (window.confirm('حذف المسافر؟')) api.delete(`/directory/travelers/${id}`).then(load).catch(() => {}) }

  const pieces = Number(goods.pieces) || 0
  const wpp = Number(goods.weight_per_piece) || 0
  const totalWeight = pieces && wpp ? pieces * wpp : 0
  const rate = Number(goods.client_rate) || 0
  const totalPrice = goods.client_mode === 'per_kg' ? totalWeight * rate : pieces * rate
  const originalRate = Number(goods.original_rate) || 0
  const originalTotal = pieces && originalRate ? pieces * originalRate : 0

  // البحث والفلاتر تتم على الخادم؛ العدادات من الخادم (الإجمالي، لا الصفحة)
  const groupOf = (s) => (s.status === 'delivered' ? 'done' : (s.allocations || []).length ? 'transit' : 'office')
  const goodsCounts = counts
  const goodsShown = goodsFilter === 'all' ? list : list.filter((s) => groupOf(s) === goodsFilter)

  const officeName = user?.office?.name || 'ChinaDz'
  const downloadSummary = () => {
    const html = buildSummaryHtml({ officeName, shipments: list, clients, travelers, algeriaOffices })
    downloadFile(`ملخص-${new Date().toISOString().slice(0, 10)}.html`, html, 'text/html;charset=utf-8')
  }
  const downloadBackup = () => {
    const json = buildBackupJson({ officeName, shipments: list, clients, travelers, algeriaOffices })
    downloadFile(`نسخة-احتياطية-${new Date().toISOString().slice(0, 10)}.json`, json, 'application/json;charset=utf-8')
  }

  const addLabel = tab === 'goods' ? 'سلعة' : tab === 'clients' ? 'زبون' : tab === 'travelers' ? 'مسافر' : ''
  const addCurrent = () => {
    if (tab === 'goods') setShowGoods(true)
    else if (tab === 'clients') { setEditingClient(null); setClient(EMPTY_CLIENT); setShowClient(true) }
    else if (tab === 'travelers') { setEditingTraveler(null); setTraveler(EMPTY_TRAVELER); setShowTraveler(true) }
  }

  const openDeliver = (s) => {
    setDeliver({ ...EMPTY_DELIVER, algeria_office_user_id: algeriaOffices.length === 1 ? algeriaOffices[0].id : '' })
    setDeliverFor(s)
  }

  const actions = (s) => (
    <>
      <button className="btn sm" onClick={() => setTrackFor(s)}>🛰 تتبع</button>
      <Menu items={[
        { icon: '👁', label: 'التفاصيل', onClick: () => setDetailsFor(s) },
        { icon: '✏️', label: 'تعديل', onClick: () => setGoodsEdit({ id: s.id, code: s.code, description: s.description || '', pieces: s.pieces || '', weight_per_piece: s.weight_per_piece || '', client_mode: s.client_mode || 'per_piece', client_rate: s.client_rate || '', original_rate: s.original_rate || '' }) },
        ...((s.client_total_final > 0 || s.client_total > 0) ? [{ icon: '🧾', label: 'فاتورة الزبون', onClick: () => setInvoiceFor({ s, type: 'client' }) }] : []),
        ...(s.traveler_total > 0 ? [{ icon: '🧾', label: 'فاتورة المسافر', onClick: () => setInvoiceFor({ s, type: 'traveler' }) }] : []),
        ...(s.status === 'received_china' ? [{ icon: '🗑', label: 'حذف', danger: true, onClick: () => removeShipment(s.id) }] : [])
      ]} />
      {s.status === 'assigned' && !(s.allocations || []).length && <button className="btn sm green" onClick={() => setStatus(s.id, 'in_transit')}>✈ في الطريق</button>}
    </>
  )

  const codeActions = (s) => (
    <div className="code-actions" onClick={(e) => e.stopPropagation()}>
      {!['delivered', 'arrived', 'seized', 'damaged', 'lost'].includes(s.status) && (Number(s.pieces) || 0) > 0 && <button className="btn sm green" onClick={() => setAllocFor(s)}>👥 توزيع</button>}
      {s.status === 'received_china' && <button className="btn sm primary" onClick={() => openDeliver(s)}>✈ توصيل السلعة</button>}
    </div>
  )

  return (
    <>
      <ErrorBox>{err}</ErrorBox>
      <SuccessBox>{ok}</SuccessBox>
      <div className="office-layout">
        <aside className="sidebar">
          <div className="side-title"><span>🏢</span> مكتب الصين</div>
          <button className={`side-item ${tab === 'dash' ? 'active' : ''}`} onClick={() => setTab('dash')}><span className="ico">📊</span> اللوحة</button>
          <button className={`side-item ${tab === 'goods' ? 'active' : ''}`} onClick={() => setTab('goods')}><span className="ico">📦</span> السلع <span className="cnt">{list.length}</span></button>
          <button className={`side-item ${tab === 'clients' ? 'active' : ''}`} onClick={() => setTab('clients')}><span className="ico">👥</span> الزبائن <span className="cnt">{clients.length}</span></button>
          <button className={`side-item ${tab === 'travelers' ? 'active' : ''}`} onClick={() => setTab('travelers')}><span className="ico">🧳</span> المسافرون <span className="cnt">{travelers.length}</span></button>
          <button className={`side-item ${tab === 'algeria' ? 'active' : ''}`} onClick={() => setTab('algeria')}><span className="ico">🏢</span> المكتب الجزائري <span className="cnt">{algeriaOffices.length}</span></button>
          {['goods', 'clients', 'travelers'].includes(tab) && <button className="btn primary side-add" onClick={addCurrent}>＋ إضافة {addLabel}</button>}
          <div className="side-logo">
            {user?.office?.logo
              ? <img src={user.office.logo} alt="شعار المكتب" />
              : <div className="side-logo-fallback">CD</div>}
            <div className="side-logo-name">{user?.office?.name || 'ChinaDz'}</div>
          </div>
          <SubscriptionInfo />
        </aside>

        <main className="content">
          {tab === 'dash' && (
            <>
              <div className="page-header">
                <div>
                  <h1>لوحة المكتب</h1>
                  <div className="page-sub">نظرة عامة على نشاط المكتب الصيني</div>
                </div>
              </div>
              <div className="stats-row">
                <div className="stat-box blue"><div className="stat-ico">📦</div><div><span className="stat-num">{list.length}</span><span className="stat-lbl">السلع</span></div></div>
                <div className="stat-box amber"><div className="stat-ico">👥</div><div><span className="stat-num">{clients.length}</span><span className="stat-lbl">الزبائن</span></div></div>
                <div className="stat-box green"><div className="stat-ico">🧳</div><div><span className="stat-num">{travelers.length}</span><span className="stat-lbl">المسافرون</span></div></div>
              </div>
              <div className="summary-grid">
                <div className="summary-box"><b>{goodsCounts.office}</b><span>في المكتب</span></div>
                <div className="summary-box amber"><b>{goodsCounts.transit}</b><span>قيد التوصيل</span></div>
                <div className="summary-box green"><b>{goodsCounts.done}</b><span>تم التوصيل</span></div>
              </div>
              <h2 className="section-title">⚡ إجراءات سريعة</h2>
              <div className="dash-actions">
                <button className="dash-action" onClick={() => setShowGoods(true)}><span className="ico">📦</span>إضافة سلعة</button>
                <button className="dash-action" onClick={() => { setEditingClient(null); setClient(EMPTY_CLIENT); setShowClient(true) }}><span className="ico">👥</span>إضافة زبون</button>
                <button className="dash-action" onClick={() => { setEditingTraveler(null); setTraveler(EMPTY_TRAVELER); setShowTraveler(true) }}><span className="ico">🧳</span>إضافة مسافر</button>
                <button className="dash-action" onClick={() => window.dispatchEvent(new CustomEvent('open-settings'))}><span className="ico">⚙️</span>الإعدادات والملخص</button>
              </div>
              <h2 className="section-title">📖 طريقة الاستخدام (4 خطوات)</h2>
              <div className="steps">
                <button className="step" onClick={() => setTab('clients')}>
                  <span className="step-num">1</span>
                  <span className="step-title">أضف الزبائن</span>
                  <span className="step-desc">سجّل زبائنك: الاسم والهاتف وبطاقة التعريف والولاية والبلدية.</span>
                </button>
                <button className="step" onClick={() => setTab('goods')}>
                  <span className="step-num">2</span>
                  <span className="step-title">أضف السلع</span>
                  <span className="step-desc">سجّل سلعة كل زبون: القطع والوزن وسعر البيع وسعر القطعة الأصلي.</span>
                </button>
                <button className="step" onClick={() => setTab('goods')}>
                  <span className="step-num">3</span>
                  <span className="step-title">وزّع على المسافرين</span>
                  <span className="step-desc">من قائمة ⋮ اضغط «توزيع» — أعطِ حصصًا لمسافرين بأسعار مختلفة.</span>
                </button>
                <button className="step" onClick={() => setTab('algeria')}>
                  <span className="step-num">4</span>
                  <span className="step-title">المكتب الجزائري</span>
                  <span className="step-desc">أنشئ حسابًا للمكتب الجزائري الذي يستلم السلع، واختره عند التوزيع.</span>
                </button>
              </div>
              <h2 className="section-title">🕒 أحدث السلع</h2>
              <Card>
                {list.length === 0 ? <Empty text="لا سلع بعد — ابدأ بإضافة أول سلعة" /> : <ShipmentTable rows={list.slice(0, 6)} actions={actions} codeActions={codeActions} onRowClick={(s) => setDetailsFor(s)} />}
              </Card>
            </>
          )}

          {['goods', 'clients', 'travelers'].includes(tab) && (
            <div className="search-row">
              <input
                className="input search-input"
                placeholder="🔍 بحث بالاسم، الهاتف، الكود، أو اسم السلعة…"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />
              {searchInput && <button className="btn sm ghost-icon" onClick={() => setSearchInput('')} title="مسح البحث">✕</button>}
            </div>
          )}

      {tab === 'goods' && (
        <>
          <div className="filter-pills">
            {[['all', 'الكل'], ['office', 'في المكتب'], ['transit', 'قيد التوصيل'], ['done', 'تم التوصيل']].map(([k, l]) => (
              <button key={k} className={goodsFilter === k ? 'active' : ''} onClick={() => setGoodsFilter(k)}>
                {l} <span className="pill-count">{goodsCounts[k]}</span>
              </button>
            ))}
          </div>
          <Card>
            {goodsShown.length === 0 ? <Empty text="لا سلع في هذه الفئة" /> : <ShipmentTable rows={goodsShown} actions={actions} codeActions={codeActions} onRowClick={(s) => setDetailsFor(s)} />}
          </Card>
          <Pagination page={page} pages={Math.max(Math.ceil(totals.goods / limit), 1)} total={totals.goods} limit={limit} onPage={setPage} onLimit={setLimit} />
        </>
      )}

      {tab === 'clients' && (
        <>
          <Card>
            {clients.length === 0 ? <Empty text={search ? 'لا نتائج مطابقة' : 'لا زبائن بعد'} /> : (
              <div className="table-wrap"><table>
                <thead><tr><th>الكود</th><th>الاسم</th><th>الهاتف</th><th>رقم التعريف</th><th>الولاية</th><th>البلدية</th><th></th></tr></thead>
                <tbody>
                  {clients.map((c) => (
                    <tr key={c.id}>
                      <td><Badge color="blue" dir="ltr">{c.code}</Badge></td>
                      <td><b>{c.name}</b></td>
                      <td dir="ltr">{c.phone || '—'}</td>
                      <td dir="ltr">{c.national_id || '—'}</td>
                      <td>{c.wilaya || '—'}</td>
                      <td>{c.commune || '—'}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button className="btn sm" onClick={() => { setClient({ name: c.name || '', phone: c.phone || '', national_id: c.national_id || '', wilaya: c.wilaya || '', commune: c.commune || '' }); setEditingClient(c.id); setShowClient(true) }}>تعديل</button>
                        <button className="btn sm danger" onClick={() => removeClient(c.id)}>حذف</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
          </Card>
          <Pagination page={page} pages={Math.max(Math.ceil(totals.clients / limit), 1)} total={totals.clients} limit={limit} onPage={setPage} onLimit={setLimit} />
        </>
      )}

      {tab === 'travelers' && (
        <>
          <Card>
            {travelers.length === 0 ? <Empty text={search ? 'لا نتائج مطابقة' : 'لا مسافرين بعد'} /> : (
              <div className="table-wrap"><table>
                <thead><tr><th>الاسم</th><th>هاتف الصين</th><th>هاتف الجزائر</th><th>الجواز</th><th>الولاية</th><th>البلدية</th><th>الحي</th><th></th></tr></thead>
                <tbody>
                  {travelers.map((t) => (
                    <tr key={t.id}>
                      <td><b>{t.name}</b></td>
                      <td dir="ltr">{t.phone_china || '—'}</td>
                      <td dir="ltr">{t.phone_algeria || '—'}</td>
                      <td dir="ltr">{t.passport || '—'}</td>
                      <td>{t.wilaya || '—'}</td>
                      <td>{t.commune || '—'}</td>
                      <td>{t.neighborhood || '—'}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button className="btn sm" onClick={() => { setTraveler({ name: t.name || '', phone_china: t.phone_china || '', phone_algeria: t.phone_algeria || '', passport: t.passport || '', passport_photo: null, wilaya: t.wilaya || '', commune: t.commune || '', neighborhood: t.neighborhood || '', traveler_code: '' }); setEditingTraveler(t.id); setShowTraveler(true) }}>تعديل</button>
                        <button className="btn sm danger" onClick={() => removeTraveler(t.id)}>حذف</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
          </Card>
          <Pagination page={page} pages={Math.max(Math.ceil(totals.travelers / limit), 1)} total={totals.travelers} limit={limit} onPage={setPage} onLimit={setLimit} />
        </>
      )}

      {/* ===== المكتب الجزائري ===== */}
      {tab === 'algeria' && (
        <>
          <Card>
            <h3>إضافة مكتب جزائري</h3>
            <form onSubmit={submitAo} className="row" style={{ alignItems: 'flex-end' }}>
              <Field label="اسم المكتب"><input className="input" value={aoForm.name} onChange={(e) => setAoForm({ ...aoForm, name: e.target.value })} required /></Field>
              <Field label="كلمة السر"><input className="input" type="password" value={aoForm.password} onChange={(e) => setAoForm({ ...aoForm, password: e.target.value })} required minLength={6} /></Field>
              <button className="btn primary">إضافة المكتب</button>
            </form>
          </Card>
          <Card style={{ marginTop: '0.8rem' }}>
            <h3>المكاتب الجزائرية المسجّلة ({algeriaOffices.length})</h3>
            {algeriaOffices.length === 0 ? <Empty text="لا مكاتب جزائرية بعد" /> : (
              <div className="table-wrap"><table>
                <thead><tr><th>الاسم</th><th>الحالة</th><th></th></tr></thead>
                <tbody>
                  {algeriaOffices.map((o) => (
                    <tr key={o.id}>
                      <td><b>{o.name}</b></td>
                      <td>{o.status === 'pending' ? <Badge color="amber">بانتظار الموافقة</Badge> : o.status === 'active' ? <Badge color="green">نشط</Badge> : <Badge color="red">مرفوض</Badge>}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button className="btn sm" onClick={() => { setAoEdit(o); setAoEditForm({ name: o.name, password: '' }) }}>تعديل</button>
                        <button className="btn sm danger" onClick={() => removeAo(o.id)}>حذف</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
          </Card>
        </>
      )}
        </main>
      </div>

      {/* ===== تعديل المكتب الجزائري ===== */}
      {aoEdit && (
        <Modal title={`تعديل المكتب الجزائري — ${aoEdit.name}`} onClose={() => setAoEdit(null)}>
          <ErrorBox>{err}</ErrorBox>
          <form onSubmit={submitAoEdit}>
            <Field label="اسم المكتب"><input className="input" value={aoEditForm.name} onChange={(e) => setAoEditForm({ ...aoEditForm, name: e.target.value })} required /></Field>
            <Field label="كلمة سر جديدة (اتركها فارغة إن لم ترد التغيير)"><input className="input" type="password" value={aoEditForm.password} onChange={(e) => setAoEditForm({ ...aoEditForm, password: e.target.value })} /></Field>
            <div className="modal-actions">
              <button type="button" className="btn" onClick={() => setAoEdit(null)}>إلغاء</button>
              <button className="btn primary">حفظ</button>
            </div>
          </form>
        </Modal>
      )}

      {/* ===== تعديل السلعة ===== */}
      {goodsEdit && (
        <Modal title={`تعديل السلعة — ${goodsEdit.code}`} onClose={() => setGoodsEdit(null)} wide>
          <ErrorBox>{err}</ErrorBox>
          <form onSubmit={submitGoodsEdit}>
            <Field label="اسم السلعة"><input className="input" value={goodsEdit.description} onChange={(e) => setGoodsEdit({ ...goodsEdit, description: e.target.value })} required /></Field>
            <div className="row">
              <Field label="عدد القطع"><input className="input" type="number" value={goodsEdit.pieces} onChange={(e) => setGoodsEdit({ ...goodsEdit, pieces: e.target.value })} /></Field>
              <Field label="وزن القطعة (كلغ)"><input className="input" type="number" step="0.01" value={goodsEdit.weight_per_piece} onChange={(e) => setGoodsEdit({ ...goodsEdit, weight_per_piece: e.target.value })} /></Field>
            </div>
            <div className="row">
              <Field label="نوع التسعير">
                <select className="input" value={goodsEdit.client_mode} onChange={(e) => setGoodsEdit({ ...goodsEdit, client_mode: e.target.value })}>
                  <option value="per_piece">بالقطعة</option>
                  <option value="per_kg">بالكيلوغرام</option>
                </select>
              </Field>
              <Field label={goodsEdit.client_mode === 'per_kg' ? 'سعر الكيلوغرام (دج)' : 'سعر القطعة الواحدة (دج)'}><input className="input" type="number" value={goodsEdit.client_rate} onChange={(e) => setGoodsEdit({ ...goodsEdit, client_rate: e.target.value })} /></Field>
            </div>
            <Field label="سعر القطعة الأصلي (دج) — للتعويض"><input className="input" type="number" value={goodsEdit.original_rate} onChange={(e) => setGoodsEdit({ ...goodsEdit, original_rate: e.target.value })} /></Field>
            <div className="modal-actions">
              <button type="button" className="btn" onClick={() => setGoodsEdit(null)}>إلغاء</button>
              <button className="btn primary">حفظ التعديل</button>
            </div>
          </form>
        </Modal>
      )}

      {/* ===== إضافة سلعة ===== */}
      {showGoods && (
        <Modal title="إضافة سلعة" onClose={() => setShowGoods(false)} wide>
          <ErrorBox>{err}</ErrorBox>
          <form onSubmit={submitGoods}>
            <Field label="كود الزبون">
              <input className="input" dir="ltr" style={{ maxWidth: 160, textAlign: 'center', letterSpacing: 2 }} placeholder="مثال AC58" maxLength={4} value={goods.client_code} onChange={(e) => { const v = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); setGoods({ ...goods, client_code: v }); lookupClient(v) }} />
              {foundClient && <div className="small" style={{ color: 'var(--green)' }}>✓ {foundClient.name} • {foundClient.phone || '—'}</div>}
              {goods.client_code.length === 4 && !foundClient && <div className="small" style={{ color: 'var(--red)' }}>الزبون غير موجود</div>}
            </Field>
            <Field label="اسم السلعة"><input className="input" value={goods.description} onChange={(e) => setGoods({ ...goods, description: e.target.value })} required /></Field>
            <div className="row">
              <Field label="عدد القطع"><input className="input" type="number" value={goods.pieces} onChange={(e) => setGoods({ ...goods, pieces: e.target.value })} /></Field>
              <Field label="وزن القطعة الواحدة (كلغ)"><input className="input" type="number" step="0.01" value={goods.weight_per_piece} onChange={(e) => setGoods({ ...goods, weight_per_piece: e.target.value })} /></Field>
              <Field label="الوزن الإجمالي (تلقائي)"><input className="input" value={totalWeight ? totalWeight + ' كلغ' : ''} readOnly disabled /></Field>
            </div>
            <div className="row">
              <Field label="التسعير">
                <select className="input" value={goods.client_mode} onChange={(e) => setGoods({ ...goods, client_mode: e.target.value })}>
                  <option value="per_kg">بالكيلوغرام</option>
                  <option value="per_piece">بالقطعة</option>
                </select>
              </Field>
              <Field label={goods.client_mode === 'per_kg' ? 'سعر الكيلوغرام (دج)' : 'سعر القطعة الواحدة (دج)'}><input className="input" type="number" value={goods.client_rate} onChange={(e) => setGoods({ ...goods, client_rate: e.target.value })} /></Field>
              <Field label="السعر الإجمالي (تلقائي)"><input className="input" value={totalPrice ? fmt(totalPrice) : ''} readOnly disabled /></Field>
            </div>
            {totalPrice > 0 && (
              <div className="small muted mb" style={{ marginTop: '-0.3rem' }}>
                {goods.client_mode === 'per_piece'
                  ? `${pieces} قطعة × ${fmt(rate)} = ${fmt(totalPrice)}`
                  : `${totalWeight} كلغ × ${fmt(rate)} = ${fmt(totalPrice)}`}
              </div>
            )}
            <div className="row">
              <Field label="سعر القطعة الأصلي (دج) — للتعويض"><input className="input" type="number" value={goods.original_rate} onChange={(e) => setGoods({ ...goods, original_rate: e.target.value })} /></Field>
              <Field label="إجمالي السعر الأصلي (تلقائي)"><input className="input" value={originalTotal ? fmt(originalTotal) : ''} readOnly disabled /></Field>
            </div>
            {originalTotal > 0 && (
              <div className="small muted mb" style={{ marginTop: '-0.3rem' }}>{pieces} قطعة × {fmt(originalRate)} = {fmt(originalTotal)} — يُستعمل لسعر التعويض</div>
            )}
            <div className="modal-actions">
              <button type="button" className="btn" onClick={() => setShowGoods(false)}>إلغاء</button>
              <button className="btn primary">تأكيد إضافة السلعة</button>
            </div>
          </form>
        </Modal>
      )}

      {/* ===== إضافة زبون ===== */}
      {showClient && (
        <Modal title={editingClient ? 'تعديل زبون' : 'إضافة زبون'} onClose={() => { setShowClient(false); setEditingClient(null) }} wide>
          <ErrorBox>{err}</ErrorBox>
          <form onSubmit={submitClient}>
            <div className="row">
              <Field label="اسم ولقب الزبون"><input className="input" value={client.name} onChange={(e) => setClient({ ...client, name: e.target.value })} required /></Field>
              <Field label="رقم الهاتف"><input className="input" dir="ltr" value={client.phone} onChange={(e) => setClient({ ...client, phone: e.target.value })} /></Field>
            </div>
            <Field label="رقم بطاقة التعريف الوطني أو رخصة السياقة"><input className="input" dir="ltr" value={client.national_id} onChange={(e) => setClient({ ...client, national_id: e.target.value })} /></Field>
            <div className="row">
              <WilayaCommune wilaya={client.wilaya} commune={client.commune} onWilaya={(v) => setClient((c) => ({ ...c, wilaya: v, commune: '' }))} onCommune={(v) => setClient((c) => ({ ...c, commune: v }))} />
            </div>
            <div className="modal-actions">
              <button type="button" className="btn" onClick={() => setShowClient(false)}>إلغاء</button>
              <button className="btn primary">{editingClient ? 'حفظ التعديل' : 'تأكيد إضافة الزبون'}</button>
            </div>
          </form>
        </Modal>
      )}

      {/* ===== إضافة مسافر ===== */}
      {showTraveler && (
        <Modal title={editingTraveler ? 'تعديل مسافر' : 'إضافة مسافر جديد'} onClose={() => { setShowTraveler(false); setEditingTraveler(null); setTravelerPreview(null) }} wide>
          <ErrorBox>{err}</ErrorBox>
          {editingTraveler ? (
            <form onSubmit={submitTraveler}>
              <div className="row">
                <Field label="اسم ولقب المسافر"><input className="input" value={traveler.name} onChange={(e) => setTraveler({ ...traveler, name: e.target.value })} required /></Field>
                <Field label="رقم الهاتف الصيني"><input className="input" dir="ltr" value={traveler.phone_china} onChange={(e) => setTraveler({ ...traveler, phone_china: e.target.value })} /></Field>
                <Field label="رقم الهاتف الجزائري"><input className="input" dir="ltr" value={traveler.phone_algeria} onChange={(e) => setTraveler({ ...traveler, phone_algeria: e.target.value })} /></Field>
              </div>
              <div className="row">
                <Field label="رقم جواز السفر"><input className="input" dir="ltr" value={traveler.passport} onChange={(e) => setTraveler({ ...traveler, passport: e.target.value })} /></Field>
                <Field label="صورة جواز السفر (اختياري)"><input type="file" accept="image/*" onChange={onTravPassport} className="input" /></Field>
              </div>
              <div className="row">
                <WilayaCommune wilaya={traveler.wilaya} commune={traveler.commune} onWilaya={(v) => setTraveler((c) => ({ ...c, wilaya: v, commune: '' }))} onCommune={(v) => setTraveler((c) => ({ ...c, commune: v }))} />
                <Field label="الحي"><input className="input" value={traveler.neighborhood} onChange={(e) => setTraveler({ ...traveler, neighborhood: e.target.value })} /></Field>
              </div>
              <div className="modal-actions">
                <button type="button" className="btn" onClick={() => setShowTraveler(false)}>إلغاء</button>
                <button className="btn primary">حفظ التعديل</button>
              </div>
            </form>
          ) : (
            <form onSubmit={submitTraveler}>
              <Field label="كود المسافر (TRV-) — من حسابه">
                <div style={{ display: 'flex', gap: '0.4rem' }}>
                  <input className="input" dir="ltr" placeholder="TRV-XXXXXXXX" value={traveler.traveler_code} onChange={(e) => setTraveler({ ...traveler, traveler_code: e.target.value.toUpperCase() })} />
                  <button type="button" className="btn sm" onClick={lookupTraveler}>عرض البيانات</button>
                </div>
              </Field>
              {travelerPreview && (
                <div className="detail-box">
                  <div className="detail-row"><span className="k">الاسم واللقب</span><b>{travelerPreview.name}</b></div>
                  <div className="detail-row"><span className="k">هاتف الصين</span><b dir="ltr">{travelerPreview.phone_china || '—'}</b></div>
                  <div className="detail-row"><span className="k">هاتف الجزائر</span><b dir="ltr">{travelerPreview.phone_algeria || '—'}</b></div>
                  <div className="detail-row"><span className="k">الجواز</span><b dir="ltr">{travelerPreview.passport || '—'}</b></div>
                  <div className="detail-row"><span className="k">الولاية / البلدية</span><b>{[travelerPreview.wilaya, travelerPreview.commune].filter(Boolean).join(' • ') || '—'}</b></div>
                </div>
              )}
              <div className="small muted mb">⚠ يجب أن يكون للمسافر حساب أولًا — الكود موجود في حسابه (يبدأ بـ TRV-).</div>
              <div className="modal-actions">
                <button type="button" className="btn" onClick={() => setShowTraveler(false)}>إلغاء</button>
                <button className="btn primary" disabled={!travelerPreview}>إضافة المسافر</button>
              </div>
            </form>
          )}
        </Modal>
      )}

      {/* ===== توصيل السلعة ===== */}
      {deliverFor && (
        <Modal title={`توصيل السلعة — ${deliverFor.code}`} onClose={() => setDeliverFor(null)}>
          <ErrorBox>{err}</ErrorBox>
          <form onSubmit={submitDeliver}>
            <Field label="المسافر">
              <select className="input" value={deliver.traveler_id} onChange={(e) => setDeliver({ ...deliver, traveler_id: e.target.value })} required>
                <option value="">اختر مسافرًا من القائمة…</option>
                {travelers.map((t) => <option key={t.id} value={t.id}>{t.name} {t.phone_algeria || t.phone_china ? `• ${t.phone_algeria || t.phone_china}` : ''}</option>)}
              </select>
            </Field>
            <Field label="المكتب الجزائري المستلم">
              <select className="input" value={deliver.algeria_office_user_id || ''} onChange={(e) => setDeliver({ ...deliver, algeria_office_user_id: e.target.value })} required>
                <option value="">اختر المكتب الجزائري…</option>
                {algeriaOffices.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
              {algeriaOffices.length === 1 && <div className="small muted">✓ مكتب واحد — تم اختياره تلقائيًا</div>}
              {algeriaOffices.length === 0 && <div className="small muted">لا توجد مكاتب جزائرية بعد</div>}
            </Field>
            <div className="row">
              <Field label="التسعير">
                <select className="input" value={deliver.traveler_mode} onChange={(e) => setDeliver({ ...deliver, traveler_mode: e.target.value })}>
                  <option value="per_kg">بالكيلوغرام</option>
                  <option value="per_piece">بالقطعة</option>
                </select>
              </Field>
              <Field label="السعر المتفق عليه (دج)"><input className="input" type="number" value={deliver.traveler_rate} onChange={(e) => setDeliver({ ...deliver, traveler_rate: e.target.value })} required /></Field>
            </div>
            <div className="small muted mb">ستظهر السلعة تلقائيًا في حساب المسافر (إن كان مربوطًا بكوده).</div>
            <div className="sig-required-note">🔏 يتطلب إتمام التسليم توقيع المسافر (على هاتفك مباشرة أو عبر QR Code) — لن تكتمل العملية قبل حفظ التوقيع.</div>
            <div className="modal-actions">
              <button type="button" className="btn" onClick={() => setDeliverFor(null)}>إلغاء</button>
              <button className="btn primary">✍️ متابعة إلى التوقيع</button>
            </div>
          </form>
        </Modal>
      )}

      {/* ===== نتيجة توليد الكودين ===== */}
      {result && (
        <Modal title="تم استلام المسافر" onClose={() => setResult(null)}>
          <SuccessBox>تم التأكيد وتوليد الكودين</SuccessBox>
          <div className="grid grid-2">
            <Card style={{ textAlign: 'center' }}>
              <div className="small muted">كود السلعة — يُعطى لصاحب السلعة</div>
              <h2 style={{ margin: '0.3rem 0' }} dir="ltr">{result.code}</h2>
              <button className="btn sm" onClick={() => navigator.clipboard?.writeText(result.code)}>نسخ</button>
            </Card>
            <Card style={{ textAlign: 'center' }}>
              <div className="small muted">كود المسافر — يُعطى للمسافر</div>
              <h2 style={{ margin: '0.3rem 0' }} dir="ltr">{result.traveler_code}</h2>
              <button className="btn sm" onClick={() => navigator.clipboard?.writeText(result.traveler_code)}>نسخ</button>
            </Card>
          </div>
          <div className="modal-actions"><button className="btn primary" onClick={() => setResult(null)}>تم</button></div>
        </Modal>
      )}

      {/* ===== نتيجة إضافة زبون ===== */}
      {clientResult && (
        <Modal title="تمت إضافة الزبون" onClose={() => setClientResult(null)}>
          <SuccessBox>تمت إضافة الزبون — احفظ كوده</SuccessBox>
          <div style={{ textAlign: 'center' }}>
            <div className="small muted">كود الزبون</div>
            <h2 style={{ margin: '0.3rem 0', letterSpacing: 3 }} dir="ltr">{clientResult.code}</h2>
            <button className="btn sm" onClick={() => navigator.clipboard?.writeText(clientResult.code)}>نسخ</button>
          </div>
          <div className="modal-actions"><button className="btn primary" onClick={() => setClientResult(null)}>تم</button></div>
        </Modal>
      )}

      {trackFor && <ShipmentTracking shipment={trackFor} onClose={() => setTrackFor(null)} />}
      {invoiceFor && <Invoice shipment={invoiceFor.s} type={invoiceFor.type} onClose={() => setInvoiceFor(null)} />}
      {detailsFor && (
        <ShipmentDetails
          shipment={detailsFor}
          onClose={() => setDetailsFor(null)}
          onTrack={() => { setTrackFor(detailsFor); setDetailsFor(null) }}
          onInvoice={(type) => { setInvoiceFor({ s: detailsFor, type }); setDetailsFor(null) }}
          onAllocStatus={(aid, status) => { api.post(`/shipments/${detailsFor.id}/allocations/${aid}/status`, { status }).then(() => { load(); setDetailsFor(null) }).catch(() => {}) }}
        />
      )}
      {allocFor && (
        <Allocations shipment={allocFor} travelers={travelers} algeriaOffices={algeriaOffices} onClose={() => setAllocFor(null)} onSaved={load} />
      )}
      {sigFor && (
        <SignatureModal
          shipment={sigFor.shipment}
          operation={sigFor.operation}
          payload={sigFor.payload}
          defaultName={sigFor.defaultName}
          onClose={() => setSigFor(null)}
          onSuccess={onDeliverSigned}
        />
      )}
    </>
  )
}
