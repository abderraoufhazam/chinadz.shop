import { useState } from 'react'
import api from '../api'
import { ErrorBox, Field, Modal, fmt } from './ui'
import SignatureModal from './SignatureModal'

export default function Allocations({ shipment, travelers, algeriaOffices = [], onClose, onSaved }) {
  const [list, setList] = useState(shipment.allocations || [])
  const [form, setForm] = useState({ traveler_id: '', pieces: '', mode: 'per_piece', rate: '', algeria_office_user_id: algeriaOffices.length === 1 ? algeriaOffices[0].id : '' })
  const [editId, setEditId] = useState(null)
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')
  const [lastCode, setLastCode] = useState('')
  const [sigFor, setSigFor] = useState(null)

  const total = Number(shipment.pieces) || 0
  const allocated = list.reduce((s, a) => s + (Number(a.pieces) || 0), 0)
  const remaining = total - allocated
  const wpp = Number(shipment.weight_per_piece) || 0
  const p = Number(form.pieces) || 0
  const rate = Number(form.rate) || 0
  const preview = form.mode === 'per_kg' ? p * wpp * rate : p * rate

  const copy = (text) => { try { navigator.clipboard.writeText(text) } catch {} setMsg('تم نسخ الكود ✓') }

  const reset = () => { setForm({ traveler_id: '', pieces: '', mode: 'per_piece', rate: '', algeria_office_user_id: algeriaOffices.length === 1 ? algeriaOffices[0].id : '' }); setEditId(null) }

  const submit = async (e) => {
    e.preventDefault(); setErr('')
    try {
      const payload = { traveler_id: form.traveler_id, pieces: p, mode: form.mode, rate, algeria_office_user_id: form.algeria_office_user_id || null }
      if (editId) {
        const r = await api.put(`/shipments/${shipment.id}/allocations/${editId}`, payload)
        setList(list.map((a) => (a.id === editId ? { ...a, ...r.data.allocation } : a)))
        setMsg('تم حفظ التعديل')
        setLastCode('')
        reset()
        if (onSaved) onSaved()
      } else {
        // الحصة الجديدة = تسليم جزء من الشحنة للمسافر: يجب توقيع المسافر أولًا
        if (!form.traveler_id) return setErr('اختر مسافرًا')
        if (!(p > 0)) return setErr('أدخل عدد القطع')
        if (p > remaining) return setErr(`المتبقي فقط ${remaining} قطعة`)
        const t = travelers.find((x) => x.id === form.traveler_id)
        setSigFor({ payload, defaultName: t?.name || '' })
      }
    } catch (e2) { setErr(e2.response?.data?.error || 'خطأ') }
  }

  // نجاح توقيع المسافر: الحصة أُنشئت على الخادم مع الإثبات
  const onAllocSigned = (res) => {
    setSigFor(null)
    let alloc = res?.allocation || null
    if (!alloc && res?.shipment) {
      const evAllocId = res.evidence?.allocation_id
      const shipAllocs = res.shipment.allocations || []
      alloc = shipAllocs.find((a) => a.id === evAllocId) || shipAllocs.find((a) => !list.some((x) => x.id === a.id)) || shipAllocs[shipAllocs.length - 1] || null
    }
    if (alloc) {
      setList((prev) => (prev.some((a) => a.id === alloc.id) ? prev : [...prev, alloc]))
      setMsg(`تمت إضافة الحصة بعد توقيع المسافر — الكود: ${alloc.code} (أعطه للمسافر)`)
      setLastCode(alloc.code || '')
    } else {
      setMsg('تم حفظ توقيع المسافر وإضافة الحصة')
      setLastCode('')
    }
    reset()
    if (onSaved) onSaved()
  }

  const remove = async (id) => {
    if (!window.confirm('حذف هذه الحصة؟')) return
    try { await api.delete(`/shipments/${shipment.id}/allocations/${id}`); setList(list.filter((a) => a.id !== id)); if (onSaved) onSaved() }
    catch (e2) { setErr(e2.response?.data?.error || 'خطأ') }
  }

  const edit = (a) => { setEditId(a.id); setForm({ traveler_id: a.traveler_id || '', pieces: a.pieces, mode: a.mode, rate: a.rate, algeria_office_user_id: a.algeria_office_user_id || '' }) }

  return (
    <Modal title={`توزيع السلعة — ${shipment.code}`} onClose={onClose} wide>
      <ErrorBox>{err}</ErrorBox>
      {msg && (
        <div className="success-box" style={{ marginBottom: '0.6rem', display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <span>{msg}</span>
          {lastCode && <button type="button" className="btn sm" onClick={() => copy(lastCode)}>📋 نسخ الكود</button>}
        </div>
      )}
      <div className="alloc-summary">
        <div><span>الإجمالي</span><b>{total}</b></div>
        <div><span>الموزّع</span><b>{allocated}</b></div>
        <div className={remaining > 0 ? 'amber' : 'green'}><span>المتبقي</span><b>{remaining}</b></div>
      </div>

      {list.length > 0 && (
        <div className="table-wrap" style={{ marginBottom: '0.8rem' }}><table>
          <thead><tr><th>المسافر</th><th>الكود</th><th>القطع</th><th>التسعير</th><th>السعر</th><th>الإجمالي</th><th></th></tr></thead>
          <tbody>
            {list.map((a) => (
              <tr key={a.id}>
                <td><b>{a.traveler_name}</b></td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  {a.code ? <span className="code-chip" dir="ltr">{a.code}</span> : '—'}
                  {a.code && <button className="btn sm" style={{ marginInlineStart: 4 }} onClick={() => copy(a.code)} title="نسخ الكود">📋</button>}
                </td>
                <td>{a.pieces}</td>
                <td>{a.mode === 'per_kg' ? 'بالكلغ' : 'بالقطعة'}</td>
                <td>{fmt(a.rate)}</td>
                <td className="money-strong">{fmt(a.total)}</td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <button className="btn sm" onClick={() => edit(a)}>تعديل</button>
                  <button className="btn sm danger" onClick={() => remove(a.id)}>حذف</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}

      <form onSubmit={submit}>
        <div className="row">
          <Field label="المسافر">
            <select className="input" value={form.traveler_id} onChange={(e) => setForm({ ...form, traveler_id: e.target.value })} required>
              <option value="">اختر مسافرًا…</option>
              {travelers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </Field>
          <Field label="عدد القطع"><input className="input" type="number" value={form.pieces} onChange={(e) => setForm({ ...form, pieces: e.target.value })} required /></Field>
          <Field label="المكتب الجزائري المستلم">
            <select className="input" value={form.algeria_office_user_id} onChange={(e) => setForm({ ...form, algeria_office_user_id: e.target.value })}>
              {algeriaOffices.length > 1 && <option value="">— اختر المكتب —</option>}
              {algeriaOffices.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
            {algeriaOffices.length === 1 && <div className="small muted">✓ مكتب واحد — تم اختياره تلقائيًا</div>}
            {algeriaOffices.length === 0 && <div className="small muted">لا توجد مكاتب جزائرية بعد</div>}
          </Field>
        </div>
        <div className="row">
          <Field label="التسعير">
            <select className="input" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })}>
              <option value="per_piece">بالقطعة</option>
              <option value="per_kg">بالكلغ</option>
            </select>
          </Field>
          <Field label={form.mode === 'per_kg' ? 'سعر الكيلوغرام (دج)' : 'سعر القطعة (دج)'}><input className="input" type="number" value={form.rate} onChange={(e) => setForm({ ...form, rate: e.target.value })} required /></Field>
        </div>
        {preview > 0 && <div className="small muted mb">إجمالي هذه الحصة: <b>{fmt(preview)}</b> • سعر القطعة الواحدة: <b>{fmt(form.mode === 'per_piece' ? rate : rate * wpp)}</b></div>}
        {!editId && <div className="sig-required-note">🔏 إضافة حصة جديدة تتطلب توقيع المسافر على استلام حصته (هاتف الموظف أو QR Code) — لا تُنشأ الحصة قبل حفظ التوقيع.</div>}
        <div className="modal-actions">
          {editId && <button type="button" className="btn" onClick={reset}>إلغاء التعديل</button>}
          <button className="btn primary">{editId ? 'حفظ التعديل' : '✍️ متابعة إلى توقيع المسافر وإضافة الحصة'}</button>
        </div>
      </form>
      {sigFor && (
        <SignatureModal
          shipment={shipment}
          operation="china_to_traveler"
          payload={sigFor.payload}
          defaultName={sigFor.defaultName}
          onClose={() => setSigFor(null)}
          onSuccess={onAllocSigned}
        />
      )}
    </Modal>
  )
}
