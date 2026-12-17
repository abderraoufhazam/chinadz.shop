import { useEffect, useState } from 'react'
import api from '../api'
import { Card, Stat } from '../components/ui'
import { Donut, BarList, LineChart } from '../components/Charts'

const RANGES = [['today', 'اليوم'], ['7d', '7 أيام'], ['30d', '30 يومًا'], ['90d', '90 يومًا'], ['year', 'هذا العام'], ['all', 'الكل']]

export default function Stats() {
  const [range, setRange] = useState('30d')
  const [data, setData] = useState(null)
  const [travelers, setTravelers] = useState([])
  const [staff, setStaff] = useState([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')

  useEffect(() => {
    setLoading(true)
    Promise.all([
      api.get('/stats/office', { params: { range } }),
      api.get('/stats/travelers'),
      api.get('/stats/staff', { params: { range } })
    ]).then(([o, t, s]) => {
      setData(o.data); setTravelers(t.data.travelers || []); setStaff(s.data.staff || []); setErr('')
    }).catch((e) => setErr(e?.response?.data?.error || 'تعذر التحميل')).finally(() => setLoading(false))
  }, [range])

  if (loading) return <div className="muted" style={{ padding: '2rem', textAlign: 'center' }}>تحميل الإحصائيات…</div>
  if (err) return <div className="muted" style={{ padding: '2rem', textAlign: 'center' }}>{err}</div>
  if (!data) return null

  const m = data.metrics
  const cards = [
    { label: 'إجمالي الشحنات', value: m.total, color: 'blue' },
    { label: 'قيد المعالجة', value: m.in_processing, color: 'orange' },
    { label: 'مخصصة لمسافر', value: m.assigned, color: 'purple' },
    { label: 'وصلت الجزائر', value: m.arrived, color: 'cyan' },
    { label: 'تم تسليمها', value: m.delivered, color: 'green' },
    { label: 'متأخرة', value: m.delayed, color: 'red' },
    { label: 'نسبة التسليم', value: data.rate + '%', color: 'green' },
    { label: 'متوسط المدة (يوم)', value: data.avgDays, color: 'gray' },
    { label: 'العملاء', value: data.clients, color: 'cyan' },
    { label: 'المسافرون النشطون', value: data.activeTravelers, color: 'purple' }
  ]

  const donut = [
    { label: 'في الصين', value: data.statusDist.china, color: '#f59e0b' },
    { label: 'مع مسافر', value: data.statusDist.with_traveler, color: '#8b5cf6' },
    { label: 'في الجزائر', value: data.statusDist.algeria, color: '#0ea5e9' },
    { label: 'سُلّمت', value: data.statusDist.delivered, color: '#22c55e' },
    { label: 'أخرى', value: data.statusDist.other, color: '#94a3b8' }
  ]

  const trendPoints = (data.trend || []).map((t) => ({ x: t.d.slice(5), y: t.c }))

  return (
    <div>
      <div className="page-head">
        <h2>الإحصائيات</h2>
        <div className="range-pills">
          {RANGES.map(([k, l]) => (
            <button key={k} className={`pill ${range === k ? 'active' : ''}`} onClick={() => setRange(k)}>{l}</button>
          ))}
        </div>
      </div>

      <div className="stat-grid">
        {cards.map((c) => <Stat key={c.label} label={c.label} value={c.value} color={c.color} />)}
      </div>

      <div className="grid-2">
        <Card><h3>توزيع الحالات</h3><Donut data={donut} /></Card>
        <Card><h3>تطور الشحنات</h3><LineChart points={trendPoints} /></Card>
      </div>

      <Card style={{ marginTop: '0.8rem' }}>
        <h3>أداء المسافرين</h3>
        <BarList data={travelers.map((t) => ({ label: t.name, value: t.delivered }))} />
        <div className="table-wrap" style={{ marginTop: '0.6rem' }}>
          <table>
            <thead><tr><th>#</th><th>المسافر</th><th>الشحنات</th><th>سُلّمت</th><th>متأخرة</th><th>نسبة النجاح</th></tr></thead>
            <tbody>
              {travelers.map((t) => (
                <tr key={t.id}><td>{t.rank}</td><td><b>{t.name}</b></td><td>{t.total}</td><td>{t.delivered}</td><td>{t.delayed}</td><td>{t.success_rate}%</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card style={{ marginTop: '0.8rem' }}>
        <h3>نشاط الموظفين</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>الموظف</th><th>الدور</th><th>العمليات</th><th>شحنات مسجّلة</th><th>توزيعات</th><th>تسليمات</th></tr></thead>
            <tbody>
              {staff.map((s) => (
                <tr key={s.id}><td><b>{s.name}</b></td><td>{s.role === 'manager' ? 'مدير' : 'موظف'}</td><td>{s.operations}</td><td>{s.shipments_registered}</td><td>{s.allocations}</td><td>{s.deliveries}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
