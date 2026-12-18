import { useEffect, useState } from 'react'
import api from '../api'
import { Card, Stat } from '../components/ui'
import { BarList } from '../components/Charts'

const ROOT = 'chinadz.shop'
const SUB_STATUS = {
  active: { label: 'فعال', cls: 'ok' },
  pending: { label: 'غير مهيأ', cls: 'warn' },
  unavailable: { label: 'غير متاح', cls: 'off' },
  checking: { label: 'جاري الفحص…', cls: 'off' }
}

export default function PlatformDashboard() {
  const [stats, setStats] = useState(null)
  const [comparison, setComparison] = useState([])
  const [officeDetail, setOfficeDetail] = useState(null)
  const [subInfo, setSubInfo] = useState(null)
  const [subInput, setSubInput] = useState('')
  const [subStatus, setSubStatus] = useState(null)
  const [subBusy, setSubBusy] = useState(false)
  const [subMsg, setSubMsg] = useState(null)

  const loadComparison = () => api.get('/admin/platform/comparison').then((r) => setComparison(r.data.offices || [])).catch(() => {})

  useEffect(() => {
    api.get('/admin/platform-stats').then((r) => setStats(r.data)).catch(() => {})
    loadComparison()
  }, [])

  const checkSubStatus = async (id) => {
    setSubStatus({ state: 'checking' })
    try {
      const r = await api.get(`/admin/offices/${id}/subdomain/status`)
      setSubStatus({ state: r.data.status, checked_at: r.data.checked_at, http: r.data.http })
    } catch {
      setSubStatus({ state: 'pending' })
    }
  }

  const viewOffice = async (id) => {
    setSubInfo(null); setSubStatus(null); setSubMsg(null); setSubInput('')
    try {
      const r = await api.get('/admin/platform/office/' + id)
      setOfficeDetail(r.data)
    } catch { return }
    try {
      const s = await api.get(`/admin/offices/${id}/subdomain`)
      setSubInfo(s.data)
      setSubInput(s.data.subdomain || s.data.suggestion || '')
      if (s.data.subdomain) checkSubStatus(id)
      else setSubStatus({ state: 'unavailable' })
    } catch (e) {
      setSubMsg({ type: 'err', text: e.response?.data?.error || 'تعذر تحميل بيانات النطاق الفرعي' })
    }
  }

  const saveSub = async () => {
    if (!officeDetail) return
    setSubMsg(null); setSubBusy(true)
    try {
      const r = await api.put(`/admin/offices/${officeDetail.office.id}/subdomain`, { subdomain: subInput })
      setSubInfo((x) => ({ ...(x || {}), subdomain: r.data.subdomain, url: r.data.url, suggestion: '' }))
      setSubInput(r.data.subdomain)
      setSubMsg({ type: 'ok', text: 'تم حفظ النطاق الفرعي ✓ — قد يحتاج DNS/SSL بعض الوقت ليصبح فعالًا' })
      loadComparison()
      checkSubStatus(officeDetail.office.id)
    } catch (e) {
      setSubMsg({ type: 'err', text: e.response?.data?.error || 'تعذر حفظ النطاق الفرعي' })
    } finally { setSubBusy(false) }
  }

  const copySub = async () => {
    const u = subInfo?.url
    if (!u) return
    let copied = false
    try {
      if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(u); copied = true }
    } catch {}
    if (!copied) {
      try {
        const ta = document.createElement('textarea')
        ta.value = u; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0'
        document.body.appendChild(ta); ta.select(); copied = document.execCommand('copy'); document.body.removeChild(ta)
      } catch {}
    }
    setSubMsg(copied ? { type: 'ok', text: 'تم نسخ الرابط ✓' } : { type: 'err', text: 'انسخ الرابط يدويًا: ' + u })
  }

  if (!stats) return <div className="muted" style={{ padding: '2rem', textAlign: 'center' }}>تحميل لوحة المالك…</div>

  const cards = [
    { label: 'المكاتب المسجلة', value: stats.offices, color: 'blue' },
    { label: 'نشطة', value: stats.active, color: 'green' },
    { label: 'معلقة', value: stats.pending, color: 'orange' },
    { label: 'مرفوضة', value: stats.rejected, color: 'red' },
    { label: 'الشحنات', value: stats.shipments, color: 'blue' },
    { label: 'العملاء', value: stats.clients, color: 'cyan' },
    { label: 'المسافرون', value: stats.travelers, color: 'purple' }
  ]

  const stLabel = subStatus ? (SUB_STATUS[subStatus.state] || SUB_STATUS.pending) : null

  return (
    <div>
      <div className="page-head"><h2>لوحة مالك المنصة</h2></div>

      <div className="stat-grid">{cards.map((c) => <Stat key={c.label} {...c} />)}</div>

      <div className="grid-2">
        <Card>
          <h3>المكاتب الأكثر نشاطًا</h3>
          <BarList data={stats.mostActive.map((o) => ({ label: o.name, value: o.shipments }))} />
        </Card>
        <Card>
          <h3>اشتراكات تقارب الانتهاء (خلال 30 يومًا)</h3>
          {stats.expiring.length === 0 ? <div className="muted small">لا شيء</div> : (
            <div className="table-wrap"><table>
              <thead><tr><th>المكتب</th><th>الانتهاء</th></tr></thead>
              <tbody>{stats.expiring.map((e, i) => <tr key={i}><td>{e.name}</td><td dir="ltr">{new Date(e.end_date).toLocaleDateString()}</td></tr>)}</tbody>
            </table></div>
          )}
          <h3 style={{ marginTop: '0.8rem' }}>اشتراكات منتهية</h3>
          {stats.expired.length === 0 ? <div className="muted small">لا شيء</div> : (
            <div className="table-wrap"><table>
              <thead><tr><th>المكتب</th><th>انتهى في</th></tr></thead>
              <tbody>{stats.expired.map((e, i) => <tr key={i}><td>{e.name}</td><td dir="ltr">{new Date(e.end_date).toLocaleDateString()}</td></tr>)}</tbody>
            </table></div>
          )}
        </Card>
      </div>

      <Card style={{ marginTop: '0.8rem' }}>
        <h3>مقارنة المكاتب</h3>
        <div className="table-wrap"><table>
          <thead><tr><th>المكتب</th><th>الحالة</th><th>النطاق الفرعي</th><th>الشحنات</th><th>العملاء</th><th>المسافرون</th><th>النشاط</th><th>نسبة التسليم</th><th>متوسط المدة (يوم)</th><th></th></tr></thead>
          <tbody>{comparison.map((o) => (
            <tr key={o.id}>
              <td><b>{o.name}</b></td><td>{o.status}</td>
              <td dir="ltr">{o.subdomain ? <a href={`https://${o.subdomain}.${ROOT}`} target="_blank" rel="noreferrer">{o.subdomain}.{ROOT}</a> : <span className="muted">—</span>}</td>
              <td>{o.shipments}</td><td>{o.clients}</td><td>{o.travelers}</td><td>{o.activity}</td>
              <td>{o.delivery_rate}%</td><td>{o.avg_days}</td>
              <td><button className="btn sm" onClick={() => viewOffice(o.id)}>إدارة</button></td>
            </tr>
          ))}</tbody>
        </table></div>
      </Card>

      {officeDetail && (
        <Card style={{ marginTop: '0.8rem' }}>
          <h3>إحصائيات: {officeDetail.office.name} <span className="muted small">(قراءة فقط)</span></h3>
          <div className="stat-grid">
            <Stat label="الشحنات" value={officeDetail.metrics.total} color="blue" />
            <Stat label="سُلّمت" value={officeDetail.metrics.delivered} color="green" />
            <Stat label="قيد المعالجة" value={officeDetail.metrics.in_progress} color="orange" />
            <Stat label="العملاء" value={officeDetail.clients} color="cyan" />
            <Stat label="المسافرون" value={officeDetail.travelers} color="purple" />
          </div>

          <div className="subdomain-panel">
            <div className="subdomain-head">
              <h3>🌐 النطاق الفرعي للمكتب</h3>
              {stLabel && <span className={`sub-badge ${stLabel.cls}`}>{stLabel.label}</span>}
            </div>

            {subInfo?.subdomain ? (
              <div className="subdomain-url-row">
                <a className="subdomain-url" href={subInfo.url} target="_blank" rel="noreferrer" dir="ltr">{subInfo.subdomain}.{subInfo.root || ROOT}</a>
                <button type="button" className="btn sm" onClick={copySub}>📋 نسخ الرابط</button>
                <button type="button" className="btn sm" onClick={() => checkSubStatus(officeDetail.office.id)}>🔄 فحص الحالة</button>
              </div>
            ) : (
              <div className="small muted">لم يُعيَّن نطاق فرعي لهذا المكتب بعد — أنشئ واحدًا أدناه.</div>
            )}

            {subStatus?.state === 'active' && <div className="sub-hint ok">✓ النطاق يعمل عبر HTTPS ويشير إلى هذا المكتب.</div>}
            {subStatus?.state === 'pending' && <div className="sub-hint warn">DNS أو شهادة SSL غير جاهز بعد. راجع خطوات إعداد Vercel وDNS في تقرير المرحلة الثامنة.</div>}
            {subStatus?.state === 'unavailable' && <div className="sub-hint">غير متاح: لم يُعيَّن نطاق فرعي بعد.</div>}

            <div className="subdomain-form">
              <label className="small muted" htmlFor="sub-input">اسم النطاق الفرعي (بدون .{ROOT})</label>
              <div className="subdomain-input-row" dir="ltr">
                <span className="sub-domain-prefix" dir="ltr">https://</span>
                <input id="sub-input" className="input" dir="ltr" value={subInput} maxLength={40} placeholder={subInfo?.suggestion || 'office1'} onChange={(e) => setSubInput(e.target.value.toLowerCase())} />
                <span className="sub-domain-suffix" dir="ltr">.{ROOT}</span>
              </div>
              <div className="subdomain-actions">
                <button type="button" className="btn sm" onClick={() => setSubInput(subInfo?.suggestion || '')} disabled={!subInfo?.suggestion}>✨ اقتراح تلقائي</button>
                <button type="button" className="btn primary sm" onClick={saveSub} disabled={subBusy}>{subBusy ? 'جاري الحفظ…' : '💾 حفظ النطاق'}</button>
              </div>
            </div>
            <div className="small muted">
              مدير المنصة فقط يمكنه إنشاء/تغيير النطاق. تغيير النطاق لا يحذف بيانات المكتب؛ النطاق القديم يتوقف عن العمل ويبدأ الجديد فورًا.
              الأسماء المحجوزة: www, api, admin, platform, mail, ftp, ... وغيرها.
            </div>
            {subMsg && <div className={subMsg.type === 'ok' ? 'sub-msg ok' : 'sub-msg err'}>{subMsg.text}</div>}
          </div>
        </Card>
      )}
    </div>
  )
}
