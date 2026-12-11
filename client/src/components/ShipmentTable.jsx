import { Badge, fmt, statusColor } from './ui'
import { usePrices } from '../PriceContext'

export default function ShipmentTable({ rows, actions, onRowClick, codeActions }) {
  const { showPrices } = usePrices()
  return (
    <div className="table-wrap">
      <table className="ship-table">
        <thead>
          <tr>
            <th>الرقم</th>
            <th>السلعة / الزبون</th>
            <th>الكمية</th>
            <th>سعر الزبون</th>
            <th>المسافر / الأجرة</th>
            <th>الحالة</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr
              key={s.id}
              onClick={onRowClick ? () => onRowClick(s) : undefined}
              style={onRowClick ? { cursor: 'pointer' } : undefined}
              title={onRowClick ? 'اضغط لعرض التفاصيل' : undefined}
            >
              <td>
                <span className="code-chip" dir="ltr">{s.code}</span>
                {codeActions && codeActions(s)}
                {s.traveler_code && <div className="small muted" dir="ltr" style={{ marginTop: 2 }}>{s.traveler_code}</div>}
              </td>
              <td>
                <div className="g-name">{s.description || '—'}</div>
                <div className="small muted">{s.client_name || '—'}</div>
              </td>
              <td>
                <div>{s.pieces ? `${s.pieces} قطعة` : '—'}</div>
                {s.weight_kg ? <div className="small muted">{s.weight_kg} كلغ</div> : null}
              </td>
              <td><span className="money-strong">{showPrices ? fmt(s.client_total_final) : '••••'}</span></td>
              <td>
                <div>{s.traveler_name || '—'}</div>
                {s.traveler_total ? <div className="money-green">{showPrices ? fmt(s.traveler_total) : '••••'}</div> : null}
              </td>
              <td><Badge color={statusColor(s.status)}>{s.status_label}</Badge></td>
              <td onClick={(e) => e.stopPropagation()} className="actions-cell">{actions ? actions(s) : null}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
