import { useState } from 'react'
import api from '../api'
import { Badge, ErrorBox, Modal, SuccessBox } from './ui'

const DIFF = { very_easy: 'سهل جدًا', easy: 'سهل', medium: 'متوسط', somewhat_hard: 'صعيب نوعًا ما', hard: 'صعب' }
const DIFF_COLOR = { very_easy: 'green', easy: 'green', medium: 'amber', somewhat_hard: 'red', hard: 'red' }

function StageRow({ st, onConfirm, onUndo }) {
  const [photo, setPhoto] = useState(null)
  const [difficulty, setDifficulty] = useState('')
  const done = st.status === 'done'

  return (
    <div className="flex" style={{ alignItems: 'flex-start', padding: '0.6rem 0', borderBottom: '1px solid var(--border)', gap: 10 }}>
      <span style={{ fontSize: '1.2rem' }}>{done ? '✅' : '⬜'}</span>
      <div style={{ flex: 1 }}>
        <div className="between">
          <b>{st.label}</b>
          {done && st.airport_difficulty && <Badge color={DIFF_COLOR[st.airport_difficulty] || 'gray'}>{DIFF[st.airport_difficulty]}</Badge>}
        </div>
        {done && st.done_at && <div className="small muted">{String(st.done_at).slice(0, 16).replace('T', ' ')}</div>}
        {done && st.photo && <img src={String(st.photo).startsWith('data:') ? st.photo : `/uploads/${st.photo}`} alt="" style={{ maxWidth: 170, borderRadius: 8, marginTop: 4, display: 'block' }} />}
        {done ? (
          <button className="btn sm ghost" onClick={() => onUndo()}>تراجع</button>
        ) : (
          <div className="flex" style={{ gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
            {st.stage === 'algeria_airport' && (
              <select className="input" style={{ width: 'auto', padding: '0.3rem 0.5rem', fontSize: '0.85rem' }} value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
                <option value="">حالة المطار…</option>
                {Object.entries(DIFF).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            )}
            <input type="file" accept="image/*" onChange={(e) => { const f = e.target.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => setPhoto(r.result); r.readAsDataURL(f) }} />
            <button className="btn sm primary" onClick={() => onConfirm(photo, difficulty || undefined)}>تأكيد المرحلة</button>
          </div>
        )}
      </div>
    </div>
  )
}

export default function StageTracker({ shipment, onClose, onChanged }) {
  const [stages, setStages] = useState(shipment.stages || [])
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')

  const update = (stage, status, photo, difficulty) => {
    setErr(''); setOk('')
    api.post(`/shipments/${shipment.id}/stage`, { stage, status, photo, airport_difficulty: difficulty })
      .then((r) => { setStages(r.data.shipment.stages); setOk('تم التحديث'); onChanged && onChanged() })
      .catch((e) => setErr(e.response?.data?.error || 'خطأ'))
  }

  return (
    <Modal title={`مسار التتبع — ${shipment.code}`} onClose={onClose} wide>
      <ErrorBox>{err}</ErrorBox>
      <SuccessBox>{ok}</SuccessBox>
      {stages.map((st) => (
        <StageRow
          key={st.stage}
          st={st}
          onConfirm={(photo, diff) => update(st.stage, 'done', photo, diff)}
          onUndo={() => update(st.stage, 'pending')}
        />
      ))}
    </Modal>
  )
}
