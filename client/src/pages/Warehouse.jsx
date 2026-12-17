import { useEffect, useState } from 'react'
import api from '../api'
import { Card, Stat, Empty, Modal, Field, Badge, fmtDate } from '../components/ui'
import Pagination from '../components/Pagination'

const OUT_REASONS = ['تخصيص لمسافر', 'تسليم للزبون', 'نقل', 'إرجاع', 'أخرى']

export default function Warehouse() {
  const [info, setInfo] = useState(null)
  const [tab, setTab] = useState('stock')
  const [stock, setStock] = useState([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(50)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [aging, setAging] = useState([])
  const [count, setCount] = useState(null)
  const [inModal, setInModal] = useState(null)      // شحنة جاري إدخالها
  const [outModal, setOutModal] = useState(null)     // شحنة جاري إخراجها
  const [locModal, setLocModal] = useState(null)     // شحنة جاري تعديل موقعها
  const [lookup, setLookup] = useState([])           // نتائج البحث للدخول
  const [loc, setLoc] = useState({ section: '', shelf: '', floor: '', slot: '' })

  const loadInfo = () => api.get('/warehouse').then((r) => setInfo(r.data)).catch(() => {})
  const loadStock = () => api.get('/warehouse/stock', { params: { q: search || undefined, page, limit } }).then((r) => { setStock(r.data.shipments || []); setTotal(r.data.total || 0) }).catch(() => {})
  const loadAging = () => api.get('/warehouse/aging').then((r) => setAging(r.data.shipments || [])).catch(() => {})
  const loadCount = () => api.get('/warehouse/count').then((r) => setCount(r.data)).catch(() => {})

  useEffect(() => { loadInfo(); loadStock(); loadAging() }, [search, page, limit])
  useEffect(() => { const t = setTimeout(() => { setSearch(searchInput); setPage(1) }, 400); return () => clearTimeout(t) }, [searchInput])
  useEffect(() => { if (tab === 'count') loadCount() }, [tab])

  const refreshAll = () => { loadInfo(); loadStock(); loadAging(); if (tab === 'count') loadCount() }

  const doLookup = (q) => {
    if (!q || q.trim().length < 2) { setLookup([]); return }
    api.get('/shipments', { params: { q, limit: 6 } }).then((r) => setLookup(r.data.shipments || [])).catch(() => {})
  }
  const enter = (s) => api.post('/warehouse/' + s.id + '/in', loc).then(() => { setInModal(null); setLoc({ section: '', shelf: '', floor: '', slot: '' }); refreshAll() })
  const exit = (s, reason) => api.post('/warehouse/' + s.id + '/out', { reason }).then(() => { setOutModal(null); refreshAll() })
  const saveLoc = (s) => api.post('/warehouse/' + s.id + '/location', loc).then(() => { setLocModal(null); setLoc({ section: '', shelf: '', floor: '', slot: '' }); refreshAll() })
  const mark = (id, missing) => api.post('/warehouse/' + id + (missing ? '/missing' : '/found')).then(loadCount)

  const alerts = []
  if (aging.length > 0) alerts.push(`${aging.length} شحنة ماكثة طويلًا`)
  if (count && count.discrepancy.no_location > 0) alerts.push(`${count.discrepancy.no_location} شحنة دون موقع`)
  if (count && count.discrepancy.missing > 0) alerts.push(`${count.discrepancy.missing} شحنة مفقودة في الجرد`)

  const locationFields = (
    <div className="loc-grid">
      <Field label="القسم"><input className="input" value={loc.section} onChange={(e) => setLoc({ ...loc, section: e.target.value })} placeholder="A" /></Field>
      <Field label="الرف"><input className="input" value={loc.shelf} onChange={(e) => setLoc({ ...loc, shelf: e.target.value })} placeholder="05" /></Field>
      <Field label="الطابق"><input className="input" value={loc.floor} onChange={(e) => setLoc({ ...loc, floor: e.target.value })} placeholder="03" /></Field>
      <Field label="الخانة"><input className="input" value={loc.slot} onChange={(e) => setLoc({ ...loc, slot: e.target.value })} placeholder="12" /></Field>
    </div>
  )

  return (
    <div>
      <div className="page-head">
        <h2>المخزن{info ? ` — ${info.warehouse.name}` : ''}</h2>
        <div className="range-pills">
          {[['stock', 'المخزون'], ['aging', 'الماكثة طويلًا'], ['count', 'الجرد']].map(([k, l]) => (
            <button key={k} className={`pill ${tab === k ? 'active' : ''}`} onClick={() => setTab(k)}>{l}</button>
          ))}
        </div>
      </div>

      {alerts.length > 0 && (
        <div className="alert-banner">⚠️ {alerts.join(' • ')}</div>
      )}

      {info && (
        <div className="stat-grid">
          <Stat label="الشحنات في المخزن" value={info.in_stock} color="blue" />
          <Stat label="دخلت اليوم" value={info.in_today} color="green" />
          <Stat label="خرجت اليوم" value={info.out_today} color="orange" />
          <Stat label="عناصر غير مسجلة" value={info.unregistered} color="red" />
        </div>
      )}

      {tab === 'stock' && (
        <>
          <div className="search-row">
            <input className="input search-input" placeholder="🔍 بحث بالكود، اسم العميل، الوصف، الموقع، أو الحالة…" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
            <button className="btn primary" onClick={() => setInModal({ open: true })}>+ إدخال شحنة</button>
          </div>
          <Card>
            {stock.length === 0 ? <Empty text="لا شحنات في المخزن" /> : (
              <div className="table-wrap"><table>
                <thead><tr><th>الكود</th><th>العميل</th><th>الوصف</th><th>الموقع</th><th>دخلت</th><th></th></tr></thead>
                <tbody>{stock.map((s) => (
                  <tr key={s.id}>
                    <td><Badge color="blue" dir="ltr">{s.code}</Badge></td>
                    <td>{s.client_name || '—'}</td>
                    <td>{s.description || '—'}</td>
                    <td><b>{s.location || <span className="muted">بدون موقع</span>}</b></td>
                    <td dir="ltr">{fmtDate(s.warehouse_in_at)}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <button className="btn sm" onClick={() => { setLoc({ section: s.warehouse_section || '', shelf: s.warehouse_shelf || '', floor: s.warehouse_floor || '', slot: s.warehouse_slot || '' }); setLocModal(s) }}>الموقع</button>
                      <button className="btn sm danger" onClick={() => setOutModal(s)}>إخراج</button>
                    </td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
          </Card>
          <Pagination page={page} pages={Math.max(Math.ceil(total / limit), 1)} total={total} limit={limit} onPage={setPage} onLimit={setLimit} />
        </>
      )}

      {tab === 'aging' && (
        <Card>
          <h3>شحنات ماكثة أكثر من {aging.length ? '' : 'المدة المحددة'}</h3>
          {aging.length === 0 ? <Empty text="لا شحنات ماكثة طويلًا" /> : (
            <div className="table-wrap"><table>
              <thead><tr><th>الكود</th><th>العميل</th><th>الوصف</th><th>الموقع</th><th>دخلت منذ</th></tr></thead>
              <tbody>{aging.map((s) => (
                <tr key={s.id}><td><Badge color="orange" dir="ltr">{s.code}</Badge></td><td>{s.client_name || '—'}</td><td>{s.description || '—'}</td><td>{s.location || '—'}</td><td dir="ltr">{fmtDate(s.warehouse_in_at)}</td></tr>
              ))}</tbody>
            </table></div>
          )}
        </Card>
      )}

      {tab === 'count' && count && (
        <>
          <Card>
            <h3>الجرد <span className="muted small">(راجع الموجود فعليًا)</span></h3>
            <div className="stat-grid" style={{ marginTop: '0.5rem' }}>
              <Stat label="المسجّل" value={count.stock.length} color="blue" />
              <Stat label="مفقود" value={count.discrepancy.missing} color="red" />
              <Stat label="بدون موقع" value={count.discrepancy.no_location} color="orange" />
              <Stat label="غير مسجّلة" value={count.unregistered.length} color="purple" />
            </div>
            <div className="table-wrap"><table>
              <thead><tr><th>الكود</th><th>العميل</th><th>الموقع</th><th>الحالة</th></tr></thead>
              <tbody>{count.stock.map((s) => (
                <tr key={s.id}>
                  <td><Badge color="blue" dir="ltr">{s.code}</Badge></td>
                  <td>{s.client_name || '—'}</td>
                  <td>{s.location || '—'}</td>
                  <td>
                    {s.warehouse_missing
                      ? <button className="btn sm" onClick={() => mark(s.id, false)}>موجود ✓</button>
                      : <button className="btn sm danger" onClick={() => mark(s.id, true)}>مفقود ✗</button>}
                  </td>
                </tr>
              ))}</tbody>
            </table></div>
          </Card>

          <Card style={{ marginTop: '0.8rem' }}>
            <h3>عناصر موجودة فعليًا وغير مسجّلة</h3>
            <AddUnregistered onAdd={loadCount} />
            {count.unregistered.length === 0 ? <div className="muted small" style={{ marginTop: '0.5rem' }}>لا عناصر</div> : (
              <div className="table-wrap"><table>
                <thead><tr><th>الوصف</th><th>ملاحظة</th><th></th></tr></thead>
                <tbody>{count.unregistered.map((u) => (
                  <tr key={u.id}><td>{u.description}</td><td>{u.note || '—'}</td><td><button className="btn sm danger" onClick={() => api.delete('/warehouse/unregistered/' + u.id).then(loadCount)}>حذف</button></td></tr>
                ))}</tbody>
              </table></div>
            )}
          </Card>

          {count.discrepancy.missing > 0 && (
            <Card style={{ marginTop: '0.8rem' }}>
              <h3>تقرير الفروقات</h3>
              <p>يوجد <b>{count.discrepancy.missing}</b> شحنة مسجّلة لكنها مفقودة فعليًا، و<b>{count.unregistered.length}</b> عنصر غير مسجّل. راجع الفروقات ثم اعتمد التسوية لإخراج المفقود.</p>
              <button className="btn primary" onClick={() => api.post('/warehouse/reconcile').then(() => { loadCount(); loadInfo() })}>اعتماد التسوية (إخراج المفقود)</button>
            </Card>
          )}
        </>
      )}

      {inModal && (
        <Modal title="إدخال شحنة إلى المخزن" onClose={() => setInModal(null)}>
          {!inModal.shipment ? (
            <>
              <Field label="كود الشحنة"><input className="input" placeholder="CD-XXXXXXXX" onChange={(e) => doLookup(e.target.value)} autoFocus /></Field>
              <div className="muted small" style={{ margin: '0.5rem 0' }}>أدخل الكود ثم اختر الشحنة:</div>
              {lookup.map((s) => (
                <div key={s.id} className="lookup-item" onClick={() => setInModal({ open: true, shipment: s })}>
                  <Badge color="blue" dir="ltr">{s.code}</Badge> <b>{s.client_name || s.description || '—'}</b>
                </div>
              ))}
            </>
          ) : (
            <>
              <div className="muted small" style={{ marginBottom: '0.6rem' }}>إدخال: <b>{inModal.shipment.code}</b></div>
              {locationFields}
              <button className="btn primary" style={{ marginTop: '0.6rem' }} onClick={() => enter(inModal.shipment)}>تأكيد الإدخال</button>
            </>
          )}
        </Modal>
      )}

      {outModal && (
        <Modal title={`إخراج ${outModal.code}`} onClose={() => setOutModal(null)}>
          <Field label="سبب الإخراج">
            <select className="input" onChange={(e) => setLoc((l) => ({ ...l, reason: e.target.value }))}>
              <option value="">اختر…</option>
              {OUT_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </Field>
          <button className="btn danger" style={{ marginTop: '0.6rem' }} onClick={() => exit(outModal, loc.reason || 'أخرى')}>تأكيد الإخراج</button>
        </Modal>
      )}

      {locModal && (
        <Modal title={`موقع ${locModal.code}`} onClose={() => setLocModal(null)}>
          {locationFields}
          <button className="btn primary" style={{ marginTop: '0.6rem' }} onClick={() => saveLoc(locModal)}>حفظ الموقع</button>
        </Modal>
      )}
    </div>
  )
}

function AddUnregistered({ onAdd }) {
  const [desc, setDesc] = useState('')
  const [note, setNote] = useState('')
  const submit = () => api.post('/warehouse/unregistered', { description: desc, note }).then(() => { setDesc(''); setNote(''); onAdd() })
  return (
    <div className="row" style={{ alignItems: 'flex-end' }}>
      <Field label="وصف العنصر"><input className="input" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="مثال: طرد بدون ملصق" /></Field>
      <Field label="ملاحظة"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <button className="btn primary" onClick={submit}>إضافة</button>
    </div>
  )
}
