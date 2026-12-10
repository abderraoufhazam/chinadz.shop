import { useEffect, useState } from 'react'
import api from '../api'
import { Modal, fmt } from './ui'

function fmtTime(iso) {
  if (!iso) return ''
  try {
    const d = new Date(iso)
    return isNaN(d.getTime()) ? '' : d.toLocaleString('ar-DZ', { dateStyle: 'short', timeStyle: 'short' })
  } catch { return '' }
}

export default function ShipmentTracking({ shipment, onClose }) {
  const [ship, setShip] = useState(shipment)

  useEffect(() => {
    let stop = false
    const load = () => api.get(`/shipments/${shipment.id}`).then((r) => { if (!stop && r.data.shipment) setShip(r.data.shipment) }).catch(() => {})
    load()
    const iv = setInterval(load, 8000)
    return () => { stop = true; clearInterval(iv) }
  }, [shipment.id])

  const allocs = ship.allocations || []
  return (
    <Modal title={`تتبع الحصص — ${ship.code}`} onClose={onClose} wide>
      <div className="between mb">
        <div className="small muted">عدد المسافرين/الحصص: <b>{allocs.length}</b></div>
        <div className="small muted">🔄 يتحدّث تلقائيًا</div>
      </div>
      {allocs.length === 0 ? (
        <div className="empty">لا حصص بعد — وزّع السلعة أولًا</div>
      ) : (
        <div className="multi-track">
          {allocs.map((a) => {
            const stages = a.stages || []
            const doneCount = stages.filter((s) => s.status === 'done').length
            return (
              <div key={a.id} className="track-col">
                <div className="track-col-head">
                  <b>{a.traveler_name}</b>
                  <span className="code-chip" dir="ltr">{a.code}</span>
                  <div className="small muted">{a.pieces} قطعة • سعر القطعة {fmt(a.piece_price)}</div>
                  <div className="small muted">{doneCount}/{stages.length} مراحل</div>
                </div>
                <div className="stage-timeline compact">
                  {stages.map((st) => (
                    <div key={st.stage} className={`stage-item ${st.status === 'done' ? 'done' : ''}`}>
                      <span className="stage-dot">{st.status === 'done' ? '✓' : ''}</span>
                      <div className="stage-content">
                        <div className="stage-label">{st.label}</div>
                        {st.status === 'done' && st.done_at && <div className="stage-time">{fmtTime(st.done_at)}</div>}
                        {st.status === 'done' && st.photo && <img className="stage-photo" src={String(st.photo).startsWith('data:') ? st.photo : `/uploads/${st.photo}`} alt="" />}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </Modal>
  )
}
