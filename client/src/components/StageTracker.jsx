import { useState } from 'react'
import api from '../api'
import { Badge, ErrorBox, Modal, SuccessBox, imgSrc } from './ui'

const DIFF = { very_easy: 'سهل جدًا', easy: 'سهل', medium: 'متوسط', somewhat_hard: 'صعيب نوعًا ما', hard: 'صعب' }
const DIFF_COLOR = { very_easy: 'green', easy: 'green', medium: 'amber', somewhat_hard: 'red', hard: 'red' }

function fmtTime(iso) {
  if (!iso) return ''
  try {
    const d = new Date(iso)
    if (isNaN(d.getTime())) return String(iso).slice(0, 16).replace('T', ' ')
    return d.toLocaleString('ar-DZ', { dateStyle: 'medium', timeStyle: 'short' })
  } catch {
    return String(iso).slice(0, 16).replace('T', ' ')
  }
}

function StageItem({ st, isCurrent, readOnly, onConfirm, onUndo }) {
  const [photo, setPhoto] = useState(null)
  const [difficulty, setDifficulty] = useState('')
  const done = st.status === 'done'
  const cls = done ? 'done' : isCurrent ? 'current' : ''

  return (
    <div className={`stage-item ${cls}`}>
      <span className="stage-dot">{done ? '✓' : ''}</span>
      <div className="stage-content">
        <div className="stage-head">
          <span className="stage-label">{st.label}</span>
          {done && st.airport_difficulty && <Badge color={DIFF_COLOR[st.airport_difficulty] || 'gray'}>{DIFF[st.airport_difficulty]}</Badge>}
          {isCurrent && !done && <Badge color="blue">المرحلة الحالية</Badge>}
        </div>
        {done && st.done_at && <div className="stage-time">✓ {fmtTime(st.done_at)}</div>}
        {done && st.photo && <img className="stage-photo" src={imgSrc(st.photo)} alt={st.label} />}

        {!readOnly && !done && (
          <div className="stage-edit">
            {st.stage === 'customs' && (
              <select className="input" style={{ width: 'auto', padding: '0.3rem 0.5rem', fontSize: '0.85rem' }} value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
                <option value="">صعوبة الجمارك…</option>
                {Object.entries(DIFF).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            )}
            {st.stage !== 'customs' && (
              <label className="btn sm" style={{ cursor: 'pointer' }}>
                إرفاق صورة
                <input type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => setPhoto(r.result); r.readAsDataURL(f) }} />
              </label>
            )}
            <button className="btn sm primary" onClick={() => onConfirm(photo, difficulty || undefined)}>تأكيد المرحلة</button>
          </div>
        )}
        {!readOnly && done && (
          <button className="btn sm ghost" onClick={onUndo}>تراجع</button>
        )}
      </div>
    </div>
  )
}

export default function StageTracker({ shipment, allocation, onClose, onChanged, readOnly }) {
  const [stages, setStages] = useState((allocation ? allocation.stages : shipment.stages) || [])
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')

  const update = (stage, status, photo, difficulty) => {
    setErr(''); setOk('')
    const url = allocation
      ? `/shipments/${shipment.id}/allocations/${allocation.id}/stage`
      : `/shipments/${shipment.id}/stage`
    api.post(url, { stage, status, photo, airport_difficulty: difficulty })
      .then((r) => {
        if (allocation) {
          setStages((prev) => prev.map((st) => (st.stage === stage ? { ...st, status, photo: photo || st.photo, airport_difficulty: difficulty || st.airport_difficulty } : st)))
        } else {
          setStages(r.data.shipment.stages)
        }
        setOk('تم التحديث'); onChanged && onChanged()
      })
      .catch((e) => setErr(e.response?.data?.error || 'خطأ'))
  }

  const currentIdx = stages.findIndex((st) => st.status !== 'done')
  const title = allocation ? `تتبع الحصة — ${allocation.code}` : `مسار تتبع السلعة — ${shipment.code}`

  return (
    <Modal title={title} onClose={onClose} wide>
      <ErrorBox>{err}</ErrorBox>
      <SuccessBox>{ok}</SuccessBox>
      <div className="stage-timeline">
        {stages.map((st, i) => (
          <StageItem
            key={st.stage}
            st={st}
            isCurrent={i === currentIdx}
            readOnly={readOnly}
            onConfirm={(photo, diff) => update(st.stage, 'done', photo, diff)}
            onUndo={() => update(st.stage, 'pending')}
          />
        ))}
      </div>
      {readOnly && <div className="small muted center" style={{ marginTop: '0.5rem' }}>عرض فقط — المسافر هو من يحدّث المسار</div>}
    </Modal>
  )
}
