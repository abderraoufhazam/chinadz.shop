// مكوّن ترقيم الصفحات (Pagination) — يتكامل مع البحث والفلاتر
export default function Pagination({ page, pages, total, limit, onPage, onLimit }) {
  if (!total || total <= limit) {
    // قائمة صغيرة: نعرض فقط العدّ إن وُجد
    return total > 0 ? <div className="pagination single"><span className="pg-info">{total} نتيجة</span></div> : null
  }
  return (
    <div className="pagination">
      <span className="pg-info">إجمالي {total} — صفحة {page} من {Math.max(pages, 1)}</span>
      <div className="pg-controls">
        <select className="input" value={limit} onChange={(e) => onLimit(Number(e.target.value))}>
          {[20, 50, 100].map((l) => <option key={l} value={l}>{l} / صفحة</option>)}
        </select>
        <button className="btn sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>‹ السابق</button>
        <button className="btn sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>التالي ›</button>
      </div>
    </div>
  )
}
