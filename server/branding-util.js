import { db } from './db.js'

// تعديل الهوية التجارية: مدير المكتب الصيني فقط
// (ليس موظف المكتب، ولا مكتب الجزائر، ولا المسافر/الزبون، ولا مدير المنصة admin)
export const canEditBranding = (u) => !!u && u.role === 'manager' && u.branch !== 'algeria'

// حذف صورة هوية قديمة من التخزين بعد استبدالها أو إزالتها — فقط إذا لم تعد مستخدمة
// (يُستدعى بعد نجاح تحديث قاعدة البيانات؛ لا يحذف أي ملف ما زال مرجعًا لأي مكتب)
export async function cleanupUnusedBrandFile(url) {
  try {
    const u = String(url || '')
    const base = process.env.SUPABASE_URL || ''
    const svc = process.env.SUPABASE_SERVICE_KEY || ''
    if (!u || !base || !svc) return false
    const prefix = base + '/storage/v1/object/public/photos/'
    if (!u.startsWith(prefix)) return false
    const path = u.slice(prefix.length)
    if (!path || path.includes('..')) return false
    const ref = await db.prepare('SELECT COUNT(*)::int AS c FROM offices WHERE logo=? OR brand_cover=?').get(u, u)
    if (ref && ref.c > 0) return false
    const r = await fetch(`${base}/storage/v1/object/photos/${path}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${svc}` }
    })
    return r.ok
  } catch { return false }
}
