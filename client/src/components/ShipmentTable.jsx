import { Badge, fmt, statusColor } from './ui'
import { usePrices } from '../PriceContext'

export default function ShipmentTable({ rows, actions, onRowClick }) {
  const { showPrices } = usePrices()
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>الرقم</th>
            <th>الوصف</th>
            <th>الزبون</th>
            <th>الكمية</th>
            <th>سعر الزبون</th>
            <th>المسافر</th>
            <th>أجرة المسافر</th>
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
                <b>{s.code}</b>
                {s.traveler_code && <div className="small muted" dir="ltr">{s.traveler_code}</div>}
              </td>
              <td>{s.description || '—'}</td>
              <td>{s.client_name || '—'}</td>
              <td>{s.weight_kg ? s.weight_kg + ' كلغ' : s.pieces ? s.pieces + ' قطعة' : '—'}</td>
              <td className="money">{showPrices ? fmt(s.client_total_final) : '••••'}</td>
              <td>{s.traveler_name || '—'}</td>
              <td className="money">{s.traveler_total ? (showPrices ? fmt(s.traveler_total) : '••••') : '—'}</td>
              <td><Badge color={statusColor(s.status)}>{s.status_label}</Badge></td>
              <td style={{ whiteSpace: 'nowrap' }} onClick={(e) => e.stopPropagation()}>{actions ? actions(s) : null}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
