import { useEffect, useState } from 'react'
import api from '../api'
import { Card, Empty, ErrorBox, Field, Modal, Stat } from '../components/ui'

export default function Admin() {
  const [offices, setOffices] = useState([])
  const [ov, setOv] = useState(null)
  const [show, setShow] = useState(false)
  const [err, setErr] = useState('')
  const [form, setForm] = useState({ name: '', city_china: '', city_algeria: '', phone: '', manager_name: '', manager_phone: '', manager_password: '' })

  const load = () => {
    api.get('/admin/offices').then((r) => setOffices(r.data.offices)).catch(() => {})
    api.get('/admin/overview').then((r) => setOv(r.data)).catch(() => {})
  }
  useEffect(() => { load() }, [])

  const submit = async (e) => { e.preventDefault(); setErr(''); try { await api.post('/admin/offices', form); setShow(false); load() } catch (e2) { setErr(e2.response?.data?.error || 'خطأ') } }

  return (
    <>
      <div className="between mb"><h1>إدارة المنصة</h1><button className="btn primary" onClick={() => setShow(true)}>+ مكتب جديد</button></div>
      {ov && (
        <div className="grid grid-4 mb">
          <Stat label="المكاتب" value={ov.offices} />
          <Stat label="المسافرون" value={ov.travelers} />
          <Stat label="الزبائن" value={ov.clients} />
          <Stat label="الشحنات" value={ov.shipments} />
        </div>
      )}
      {offices.length === 0 ? <Empty text="لا مكاتب" /> : (
        <div className="table-wrap"><Card><table>
          <thead><tr><th>الاسم</th><th>الصين</th><th>الجزائر</th><th>الهاتف</th></tr></thead>
          <tbody>
            {offices.map((o) => (
              <tr key={o.id}><td><b>{o.name}</b></td><td>{o.city_china || '—'}</td><td>{o.city_algeria || '—'}</td><td dir="ltr">{o.phone || '—'}</td></tr>
            ))}
          </tbody>
        </table></Card></div>
      )}

      {show && (
        <Modal title="مكتب جديد" onClose={() => setShow(false)} wide>
          <ErrorBox>{err}</ErrorBox>
          <form onSubmit={submit}>
            <div className="row">
              <Field label="اسم المكتب"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></Field>
              <Field label="هاتف المكتب"><input className="input" dir="ltr" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
            </div>
            <div className="row">
              <Field label="مدينة الصين"><input className="input" value={form.city_china} onChange={(e) => setForm({ ...form, city_china: e.target.value })} /></Field>
              <Field label="مدينة الجزائر"><input className="input" value={form.city_algeria} onChange={(e) => setForm({ ...form, city_algeria: e.target.value })} /></Field>
            </div>
            <h3 className="section-title">حساب المدير</h3>
            <div className="row">
              <Field label="اسم المدير"><input className="input" value={form.manager_name} onChange={(e) => setForm({ ...form, manager_name: e.target.value })} required /></Field>
              <Field label="هاتف المدير"><input className="input" dir="ltr" value={form.manager_phone} onChange={(e) => setForm({ ...form, manager_phone: e.target.value })} required /></Field>
              <Field label="كلمة سر المدير"><input className="input" type="password" value={form.manager_password} onChange={(e) => setForm({ ...form, manager_password: e.target.value })} required minLength={6} /></Field>
            </div>
            <div className="modal-actions"><button type="button" className="btn" onClick={() => setShow(false)}>إلغاء</button><button className="btn primary">إنشاء المكتب</button></div>
          </form>
        </Modal>
      )}
    </>
  )
}
