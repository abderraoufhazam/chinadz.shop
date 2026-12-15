import { useEffect, useState } from 'react'
import api from '../api'
import { Badge, Card, Empty, ErrorBox, Modal, Stat, SuccessBox } from '../components/ui'
import AdminSubscriptions from '../components/AdminSubscriptions'

export default function AdminPanel() {
  const [ov, setOv] = useState(null)
  const [offices, setOffices] = useState([])
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  const [codeModal, setCodeModal] = useState(null)
  const [ao, setAo] = useState([])
  const [tab, setTab] = useState('overview')

  const load = () => {
    api.get('/admin/overview').then((r) => setOv(r.data)).catch(() => {})
    api.get('/admin/offices').then((r) => setOffices(r.data.offices)).catch(() => {})
    api.get('/admin/algeria-offices').then((r) => setAo(r.data.offices)).catch(() => {})
  }
  useEffect(() => { load() }, [])

  const downloadBackup = async () => {
    setErr(''); setOk('')
    try {
      const r = await api.get('/admin/backup')
      const blob = new Blob([JSON.stringify(r.data, null, 2)], { type: 'application/json;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `نسخة-احتياطية-${new Date().toISOString().slice(0, 10)}.json`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      setTimeout(() => URL.revokeObjectURL(url), 1500)
      setOk(`تم تنزيل النسخة الاحتياطية (${Object.keys(r.data.tables || {}).length} جداول)`)
    } catch (e2) { setErr(e2.response?.data?.error || 'فشل التنزيل') }
  }

  const generateCode = (id) => {
    setErr('')
    api.post(`/admin/offices/${id}/generate-code`).then((r) => { setCodeModal(r.data.office); load() }).catch((e) => setErr(e.response?.data?.error || 'خطأ'))
  }
  const reject = (id) => api.post(`/admin/offices/${id}/reject`).then(load).catch(() => {})
  const approveAo = (id) => api.post(`/admin/algeria-offices/${id}/approve`).then(load).catch(() => {})
  const rejectAo = (id) => api.post(`/admin/algeria-offices/${id}/reject`).then(load).catch(() => {})

  const statusBadge = (o) => {
    if (o.status === 'active') return <Badge color="green">نشط</Badge>
    if (o.status === 'rejected') return <Badge color="red">مرفوض</Badge>
    if (o.subscription_code) return <Badge color="blue">بانتظار التفعيل</Badge>
    return <Badge color="amber">قيد الانتظار</Badge>
  }

  return (
    <>
      <div className="tabs mb">
        <button className={`btn sm ${tab === 'overview' ? 'primary' : ''}`} onClick={() => setTab('overview')}>المكاتب</button>
        <button className={`btn sm ${tab === 'subscriptions' ? 'primary' : ''}`} onClick={() => setTab('subscriptions')}>إدارة الاشتراكات</button>
      </div>
      {tab === 'subscriptions' ? <AdminSubscriptions /> : (<>
      <div className="between mb">
        <h1 style={{ margin: 0 }}>لوحة التحكم</h1>
        <button className="btn primary" onClick={downloadBackup}>💾 نسخة احتياطية كاملة</button>
      </div>
      <ErrorBox>{err}</ErrorBox>
      <SuccessBox>{ok}</SuccessBox>
      {ov && (
        <div className="grid grid-4 mb">
          <Stat label="قيد الانتظار" value={ov.pending} color={ov.pending ? 'amber' : ''} />
          <Stat label="بانتظار التفعيل" value={ov.awaiting} color={ov.awaiting ? 'blue' : ''} />
          <Stat label="مكاتب نشطة" value={ov.active} color="green" />
          <Stat label="الشحنات" value={ov.shipments} />
        </div>
      )}
      <Card>
        <h2>المكاتب المسجّلة</h2>
        {offices.length === 0 ? <Empty text="لا مكاتب مسجّلة بعد" /> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>المكتب</th><th>المدير</th><th>الهاتف</th><th>كود التفعيل</th><th>الحالة</th><th></th></tr></thead>
              <tbody>
                {offices.map((o) => (
                  <tr key={o.id}>
                    <td><b>{o.name}</b><div className="small muted">{(o.address_china || o.city_china || '—')} ← {(o.address_algeria || o.city_algeria || '—')}</div></td>
                    <td>{o.manager_name || '—'}</td>
                    <td dir="ltr">{o.manager_phone || o.phone || '—'}</td>
                    <td dir="ltr">{o.subscription_code ? <b>{o.subscription_code}</b> : '—'}</td>
                    <td>{statusBadge(o)}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {o.status === 'pending' && !o.subscription_code && (
                        <>
                          <button className="btn sm primary" onClick={() => generateCode(o.id)}>توليد كود</button>
                          <button className="btn sm danger" onClick={() => reject(o.id)}>رفض</button>
                        </>
                      )}
                      {o.subscription_code && o.status !== 'active' && (
                        <button className="btn sm" onClick={() => navigator.clipboard?.writeText(o.subscription_code)}>نسخ الكود</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card style={{ marginTop: '0.8rem' }}>
        <h2>المكاتب الجزائرية بانتظار الموافقة ({ao.length})</h2>
        {ao.length === 0 ? <Empty text="لا طلبات" /> : (
          <div className="table-wrap"><table>
            <thead><tr><th>الاسم</th><th>تابع لمكتب</th><th></th></tr></thead>
            <tbody>
              {ao.map((o) => (
                <tr key={o.id}>
                  <td><b>{o.name}</b></td>
                  <td>{o.office_name || '—'}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button className="btn sm green" onClick={() => approveAo(o.id)}>قبول</button>
                    <button className="btn sm danger" onClick={() => rejectAo(o.id)}>رفض</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </Card>

      {codeModal && (
        <Modal title="كود التفعيل" onClose={() => setCodeModal(null)}>
          <div style={{ textAlign: 'center' }}>
            <div className="small muted mb">أعطِ هذا الكود لمدير المكتب بعد استلام الدفع</div>
            <h2 style={{ letterSpacing: 3, margin: '0.5rem 0' }} dir="ltr">{codeModal.subscription_code}</h2>
            <div className="small muted">المكتب: {codeModal.name}</div>
            <div className="modal-actions" style={{ justifyContent: 'center' }}>
              <button className="btn primary" onClick={() => { navigator.clipboard?.writeText(codeModal.subscription_code); setCodeModal(null) }}>نسخ وإغلاق</button>
            </div>
          </div>
        </Modal>
      )}
      </>)}
    </>
  )
}
