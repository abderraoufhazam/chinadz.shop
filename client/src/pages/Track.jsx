import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import api from '../api'
import { Card, Empty } from '../components/ui'

const DIFF = { very_easy: 'سهل جدًا', easy: 'سهل', medium: 'متوسط', somewhat_hard: 'صعيب نوعًا ما', hard: 'صعب' }
const DIFF_COLOR = { very_easy: 'green', easy: 'green', medium: 'amber', somewhat_hard: 'red', hard: 'red' }

export default function Track() {
  const { code } = useParams()
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    api.get(`/tracking/${code}`).then((r) => setData(r.data.shipment)).catch((e) => setErr(e.response?.data?.error || 'خطأ'))
  }, [code])

  const fmtTime = (iso) => {
    if (!iso) return ''
    const d = new Date(iso)
    if (isNaN(d)) return ''
    return d.toLocaleString('ar-DZ', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
  }

  return (
    <div className="login-page">
      <div className="login-box" style={{ maxWidth: 540 }}>
        <div className="brand" style={{ marginBottom: '1rem' }}><span className="logo">CD</span> ChinaDz — تتبع السلعة</div>
        {err && <div className="error-box">{err}</div>}
        {!data && !err && <Empty text="جاري التحميل…" />}
        {data && (
          <Card>
            <div style={{ textAlign: 'center', marginBottom: '0.5rem' }}>
              <div className="muted small">رقم السلعة</div>
              <h2 style={{ margin: 0, letterSpacing: 1 }} dir="ltr">{data.code}</h2>
            </div>
            <ul className="timeline">
              {data.stages.map((st, i) => {
                const done = st.status === 'done'
                const current = !done && (i === 0 || data.stages[i - 1]?.status === 'done')
                return (
                  <li key={st.stage} className={done ? 'done' : current ? 'current' : ''}>
                    <span className="dot" />
                    <div>
                      <div className="t">{st.label} {done && '✓'}</div>
                      {done && st.airport_difficulty && (
                        <div><span className={`badge ${DIFF_COLOR[st.airport_difficulty] || 'gray'}`}>حالة المطار: {DIFF[st.airport_difficulty]}</span></div>
                      )}
                      {done && st.done_at && <div className="when">{fmtTime(st.done_at)}</div>}
                      {done && st.photo && <img src={String(st.photo).startsWith('data:') ? st.photo : `/uploads/${st.photo}`} alt={st.label} style={{ maxWidth: '100%', borderRadius: 8, marginTop: 6, display: 'block' }} />}
                    </div>
                  </li>
                )
              })}
            </ul>
          </Card>
        )}
      </div>
    </div>
  )
}
