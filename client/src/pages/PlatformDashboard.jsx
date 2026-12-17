import { useEffect, useState } from 'react'
import api from '../api'
import { Card, Stat } from '../components/ui'
import { BarList } from '../components/Charts'

export default function PlatformDashboard() {
  const [stats, setStats] = useState(null)
  const [comparison, setComparison] = useState([])
  const [officeDetail, setOfficeDetail] = useState(null)

  useEffect(() => {
    api.get('/admin/platform-stats').then((r) => setStats(r.data)).catch(() => {})
    api.get('/admin/platform/comparison').then((r) => setComparison(r.data.offices || [])).catch(() => {})
  }, [])

  const viewOffice = (id) => api.get('/admin/platform/office/' + id).then((r) => setOfficeDetail(r.data)).catch(() => {})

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
          <thead><tr><th>المكتب</th><th>الحالة</th><th>الشحنات</th><th>العملاء</th><th>المسافرون</th><th>النشاط</th><th>نسبة التسليم</th><th>متوسط المدة (يوم)</th><th></th></tr></thead>
          <tbody>{comparison.map((o) => (
            <tr key={o.id}>
              <td><b>{o.name}</b></td><td>{o.status}</td><td>{o.shipments}</td><td>{o.clients}</td><td>{o.travelers}</td><td>{o.activity}</td>
              <td>{o.delivery_rate}%</td><td>{o.avg_days}</td>
              <td><button className="btn sm" onClick={() => viewOffice(o.id)}>عرض</button></td>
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
        </Card>
      )}
    </div>
  )
}
