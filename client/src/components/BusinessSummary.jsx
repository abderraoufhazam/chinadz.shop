import { useEffect, useState } from 'react'
import api from '../api'
import { Modal, fmt } from './ui'

export default function BusinessSummary({ onClose }) {
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    api.get('/shipments/summary').then((r) => setData(r.data)).catch((e) => setErr(e.response?.data?.error || 'خطأ'))
  }, [])
  return (
    <Modal title="ملخص الأعمال والربح الصافي" onClose={onClose} wide>
      {err && <div className="error-box">{err}</div>}
      {!data ? <div className="empty">جاري التحميل…</div> : (
        <>
          <div className="summary-grid">
            <div className="summary-box"><b>{data.counts.total}</b><span>إجمالي السلع</span></div>
            <div className="summary-box green"><b>{data.counts.done}</b><span>وصلت للمكتب الجزائري</span></div>
            <div className="summary-box amber"><b>{data.counts.in_progress}</b><span>قيد المعالجة</span></div>
          </div>
          <div className="summary-grid">
            <div className="summary-box"><b>{fmt(data.totals.client)}</b><span>مبيعات الزبائن (السلع المسلّمة)</span></div>
            <div className="summary-box amber"><b>{fmt(data.totals.traveler)}</b><span>أجور المسافرين (السلع المسلّمة)</span></div>
            <div className="summary-box green"><b>{fmt(data.totals.profit)}</b><span>الربح الصافي</span></div>
          </div>
          <div className="small muted" style={{ marginTop: '0.4rem' }}>الربح يُحتسب فقط على السلع التي وصلت إلى المكتب الجزائري.</div>
          <div className="modal-actions">
            <button className="btn primary" onClick={onClose}>إغلاق</button>
          </div>
        </>
      )}
    </Modal>
  )
}
