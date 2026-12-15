import jwt from 'jsonwebtoken'
import { db } from './db.js'

const JWT_SECRET = process.env.JWT_SECRET || ''
if (!JWT_SECRET && process.env.NODE_ENV === 'production') {
  throw new Error('JWT_SECRET مفقود في بيئة الإنتاج — لا يمكن تشغيل التطبيق بأمان')
}
export const SECRET = JWT_SECRET || 'chinadz-dev-secret-change-me'

export function signToken(user) {
  return jwt.sign(
    { id: user.id, role: user.role, office_id: user.office_id, branch: user.branch, tv: user.token_version || 0 },
    SECRET,
    { expiresIn: '30d' }
  )
}

// إبطال كل الجلسات الحالية لمستخدم (بعد تغيير كلمة السر أو التعطيل)
export async function invalidateSessions(userId) {
  await db.prepare('UPDATE users SET token_version = COALESCE(token_version, 0) + 1 WHERE id = ?').run(userId)
}

export async function requireAuth(req, res, next) {
  const h = req.headers.authorization || ''
  const token = h.startsWith('Bearer ') ? h.slice(7) : null
  if (!token) return res.status(401).json({ error: 'غير مصرح' })
  try {
    const payload = jwt.verify(token, SECRET)
    const user = await db.prepare('SELECT * FROM users WHERE id = ?').get(payload.id)
    if (!user) return res.status(401).json({ error: 'حساب غير موجود' })
    if (user.status === 'rejected') return res.status(401).json({ error: 'تم تعطيل حسابك — راجع الإدارة' })
    if (user.status === 'pending') return res.status(401).json({ error: 'حسابك بانتظار موافقة الإدارة' })
    const tv = typeof payload.tv === 'number' ? payload.tv : 0
    if (tv !== (user.token_version || 0)) return res.status(401).json({ error: 'انتهت الجلسة — سجّل الدخول من جديد' })
    req.user = user
    next()
  } catch {
    return res.status(401).json({ error: 'انتهت الجلسة' })
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'غير مصرح' })
    if (!roles.includes(req.user.role)) return res.status(403).json({ error: 'لا تملك الصلاحية' })
    next()
  }
}

export const isOfficeRole = (u) => u.role === 'manager' || u.role === 'staff'
export const isOfficeAdmin = (u) => u.role === 'admin' || u.role === 'manager'
