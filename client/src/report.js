export function downloadFile(name, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const money = (n) => (Number(n) || 0).toLocaleString('fr-DZ') + ' دج'
const dt = () => new Date().toLocaleString('ar-DZ', { dateStyle: 'medium', timeStyle: 'short' })

export function buildSummaryHtml({ officeName = 'ChinaDz', shipments = [], clients = [], travelers = [], algeriaOffices = [] }) {
  const totalClient = shipments.reduce((s, x) => s + (Number(x.client_total_final) || 0), 0)
  const totalTraveler = shipments.reduce((s, x) => s + (Number(x.traveler_total) || 0), 0)
  const profit = totalClient - totalTraveler
  const rowGoods = shipments.map((s, i) => `<tr><td>${i + 1}</td><td>${esc(s.code)}</td><td>${esc(s.description || '—')}</td><td>${esc(s.client_name || '—')}</td><td>${esc(s.client_phone || '—')}</td><td>${money(s.client_total_final)}</td><td>${esc(s.traveler_name || '—')}</td><td>${money(s.traveler_total)}</td><td>${esc(s.status_label || s.status)}</td></tr>`).join('')
  const rowClients = clients.map((c, i) => `<tr><td>${i + 1}</td><td>${esc(c.code)}</td><td>${esc(c.name)}</td><td>${esc(c.phone || '—')}</td><td>${esc([c.wilaya, c.commune].filter(Boolean).join(' • ') || '—')}</td></tr>`).join('')
  const rowTravelers = travelers.map((t, i) => `<tr><td>${i + 1}</td><td>${esc(t.name)}</td><td>${esc(t.phone_china || '—')}</td><td>${esc(t.phone_algeria || '—')}</td><td>${esc(t.passport || '—')}</td></tr>`).join('')
  const rowOffices = algeriaOffices.map((o, i) => `<tr><td>${i + 1}</td><td>${esc(o.name)}</td><td>${esc(o.username || '—')}</td><td>${esc(o.status)}</td></tr>`).join('')
  return `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>ملخص المعاملات — ${esc(officeName)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: "Tajawal", "Segoe UI", Tahoma, sans-serif; margin: 0; padding: 24px; color: #0f172a; background: #fff; }
  h1 { font-size: 20px; margin: 0 0 2px; }
  .sub { color: #64748b; font-size: 12px; margin-bottom: 14px; }
  .stats { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 18px; }
  .stat { flex: 1; min-width: 130px; border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 12px; background: #f8fafc; }
  .stat b { display: block; font-size: 18px; }
  .stat span { color: #64748b; font-size: 11px; }
  h2 { font-size: 14px; margin: 18px 0 6px; color: #1d4ed8; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; }
  th, td { border: 1px solid #e2e8f0; padding: 5px 7px; text-align: right; }
  th { background: #eff6ff; color: #1e3a8a; font-weight: 700; }
  tr:nth-child(even) td { background: #f8fafc; }
  .money { font-weight: 700; color: #1d4ed8; white-space: nowrap; }
  .foot { margin-top: 20px; color: #94a3b8; font-size: 10px; text-align: center; }
  @media print { @page { size: A4; margin: 10mm; } body { padding: 0; } }
</style></head><body>
  <h1>${esc(officeName)} — الملخص الإجمالي للمعاملات</h1>
  <div class="sub">تاريخ الإصدار: ${esc(dt())}</div>
  <div class="stats">
    <div class="stat"><b>${shipments.length}</b><span>السلع</span></div>
    <div class="stat"><b>${clients.length}</b><span>الزبائن</span></div>
    <div class="stat"><b>${travelers.length}</b><span>المسافرون</span></div>
    <div class="stat"><b>${money(totalClient)}</b><span>إجمالي مبيعات الزبائن</span></div>
    <div class="stat"><b>${money(totalTraveler)}</b><span>إجمالي أجور المسافرين</span></div>
    <div class="stat"><b>${money(profit)}</b><span>الربح الصافي</span></div>
  </div>
  <h2>السلع (${shipments.length})</h2>
  <table><thead><tr><th>#</th><th>الكود</th><th>السلعة</th><th>الزبون</th><th>الهاتف</th><th>سعر الزبون</th><th>المسافر</th><th>الأجرة</th><th>الحالة</th></tr></thead><tbody>${rowGoods || '<tr><td colspan="9" style="text-align:center;color:#94a3b8">لا توجد بيانات</td></tr>'}</tbody></table>
  <h2>الزبائن (${clients.length})</h2>
  <table><thead><tr><th>#</th><th>الكود</th><th>الاسم</th><th>الهاتف</th><th>الولاية / البلدية</th></tr></thead><tbody>${rowClients || '<tr><td colspan="5" style="text-align:center;color:#94a3b8">لا توجد بيانات</td></tr>'}</tbody></table>
  <h2>المسافرون (${travelers.length})</h2>
  <table><thead><tr><th>#</th><th>الاسم</th><th>هاتف الصين</th><th>هاتف الجزائر</th><th>الجواز</th></tr></thead><tbody>${rowTravelers || '<tr><td colspan="5" style="text-align:center;color:#94a3b8">لا توجد بيانات</td></tr>'}</tbody></table>
  ${algeriaOffices.length ? `<h2>مكاتب الجزائر (${algeriaOffices.length})</h2><table><thead><tr><th>#</th><th>الاسم</th><th>المستخدم</th><th>الحالة</th></tr></thead><tbody>${rowOffices}</tbody></table>` : ''}
  <div class="foot">تم إنشاء هذا الملخص تلقائيًا بواسطة ChinaDz</div>
  <script>window.onload = () => setTimeout(() => window.print(), 400)</script>
</body></html>`
}

export function buildBackupJson({ officeName = 'ChinaDz', shipments = [], clients = [], travelers = [], algeriaOffices = [] }) {
  return JSON.stringify({
    app: 'ChinaDz',
    office: officeName,
    generated_at: new Date().toISOString(),
    counts: { shipments: shipments.length, clients: clients.length, travelers: travelers.length, algeria_offices: algeriaOffices.length },
    shipments, clients, travelers, algeria_offices: algeriaOffices
  }, null, 2)
}
