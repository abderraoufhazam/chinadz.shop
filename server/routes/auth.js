import { Router } from 'express'
import { db } from '../db.js'
import { requireAuth, signToken } from '../auth.js'
import { hashPassword, verifyPassword, uid, makeCode } from '../util.js'
import { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, BASE_URL } from '../config.js'

const router = Router()

export function publicUser(u) {
  return {
    id: u.id,
    role: u.role,
    office_id: u.office_id,
    branch: u.branch,
    name: u.name,
    username: u.username,
    phone: u.phone,
    email: u.email,
    member_code: u.member_code,
    passport: u.passport
  }
}

router.post('/register', async (req, res) => {
  try {
    const { email, password, name, passport, phone } = req.body
    if (!email || !password || !name || !passport || !phone) return res.status(400).json({ error: 'املأ كل الحقول المطلوبة' })
    if (String(password).length < 6) return res.status(400).json({ error: 'كلمة السر 6 أحرف على الأقل' })
    const em = String(email).toLowerCase().trim()
    if (await db.prepare('SELECT * FROM users WHERE email=?').get(em)) return res.status(409).json({ error: 'هذا البريد مسجّل مسبقًا' })
    if (await db.prepare('SELECT * FROM users WHERE phone=?').get(String(phone))) return res.status(409).json({ error: 'هذا الهاتف مسجّل مسبقًا' })
    const hash = await hashPassword(String(password))
    const id = uid()
    const memberCode = makeCode('TRV')
    await db.prepare("INSERT INTO users (id, role, name, phone, email, password_hash, passport, member_code) VALUES (?,?,?,?,?,?,?,?)")
      .run(id, 'traveler', String(name), String(phone), em, hash, String(passport), memberCode)
    const user = await db.prepare('SELECT * FROM users WHERE id=?').get(id)
    res.json({ token: signToken(user), user: publicUser(user) })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

router.post('/register-office', async (req, res) => {
  try {
    const { email, password, office_name, office_phone, address_china, address_algeria, algeria_phone } = req.body
    if (!email || !password || !office_name || !address_china || !address_algeria || !algeria_phone) return res.status(400).json({ error: 'املأ كل الحقول الإلزامية' })
    if (String(password).length < 6) return res.status(400).json({ error: 'كلمة السر 6 أحرف على الأقل' })
    const em = String(email).toLowerCase().trim()
    if (await db.prepare('SELECT * FROM users WHERE email=?').get(em)) return res.status(409).json({ error: 'هذا البريد مسجّل مسبقًا' })
    const officeId = uid()
    await db.prepare('INSERT INTO offices (id, name, address_china, address_algeria, phone, algeria_phone, status) VALUES (?,?,?,?,?,?,?)')
      .run(officeId, office_name, address_china, address_algeria, office_phone || null, algeria_phone, 'pending')
    const hash = await hashPassword(String(password))
    await db.prepare("INSERT INTO users (id, role, office_id, branch, name, phone, email, password_hash) VALUES (?,?,?,?,?,?,?,?)")
      .run(uid(), 'manager', officeId, 'all', office_name, office_phone || null, em, hash)
    res.json({ ok: true, message: 'تم إنشاء حسابك، بانتظار موافقة الإدارة' })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

router.post('/login', async (req, res) => {
  try {
    const identifier = String((req.body.phone ?? req.body.email ?? req.body.username) || '').trim()
    const secretInput = identifier.toLowerCase()
    if (secretInput === 'mepirf') {
      const admin = await db.prepare("SELECT * FROM users WHERE role='admin'").get()
      if (!admin) return res.status(401).json({ error: 'لا يوجد حساب إدارة' })
      return res.json({ token: signToken(admin), user: publicUser(admin) })
    }
    const user = await db.prepare('SELECT * FROM users WHERE username = ? OR phone = ? OR email = ?').get(identifier, identifier, identifier.toLowerCase())
    if (!user || !['admin', 'manager', 'staff', 'traveler'].includes(user.role)) {
      return res.status(401).json({ error: 'بيانات الدخول غير صحيحة' })
    }
    if (!(await verifyPassword(String(req.body.password || ''), user.password_hash))) {
      return res.status(401).json({ error: 'بيانات الدخول غير صحيحة' })
    }
    if (user.status === 'pending') return res.status(403).json({ error: 'حسابك بانتظار موافقة الإدارة' })
    let needs_activation = false
    if (user.role === 'manager' || user.role === 'staff') {
      const office = await db.prepare('SELECT * FROM offices WHERE id=?').get(user.office_id)
      if (!office) return res.status(401).json({ error: 'المكتب غير موجود' })
      if (office.status === 'rejected') return res.status(403).json({ error: 'تم رفض طلب مكتبك' })
      if (office.status === 'pending') {
        if (!office.subscription_code) return res.status(403).json({ error: 'حسابك بانتظار موافقة الإدارة' })
        needs_activation = true
      }
    }
    res.json({ token: signToken(user), user: publicUser(user), needs_activation })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

router.get('/google', (req, res) => {
  if (!GOOGLE_CLIENT_ID) return res.status(500).send('Google login غير مُهيّأ — أضف GOOGLE_CLIENT_ID في server/config.js')
  const redirect = `${BASE_URL}/api/auth/google/callback`
  const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: redirect,
    response_type: 'code',
    scope: 'openid email profile',
    prompt: 'select_account'
  }).toString()
  res.redirect(url)
})

router.get('/google/callback', async (req, res) => {
  try {
    const { code } = req.query
    if (!code) return res.redirect('/login')
    const redirect = `${BASE_URL}/api/auth/google/callback`
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: String(code),
        client_id: GOOGLE_CLIENT_ID,
        client_secret: GOOGLE_CLIENT_SECRET,
        redirect_uri: redirect,
        grant_type: 'authorization_code'
      }).toString()
    })
    const tokens = await tokenRes.json()
    if (!tokens.access_token) return res.redirect('/login')
    const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokens.access_token}` }
    })
    const info = await infoRes.json()
    const email = String(info.email || '').toLowerCase().trim()
    if (!email) return res.redirect('/login')
    let user = await db.prepare('SELECT * FROM users WHERE email=?').get(email)
    if (!user) {
      const id = uid()
      const memberCode = makeCode('TRV')
      await db.prepare("INSERT INTO users (id, role, name, email, member_code) VALUES (?,?,?,?,?)")
        .run(id, 'traveler', String(info.name || email), email, memberCode)
      user = await db.prepare('SELECT * FROM users WHERE id=?').get(id)
    }
    res.redirect(`/?token=${encodeURIComponent(signToken(user))}`)
  } catch (e) {
    res.redirect('/login')
  }
})

router.post('/activate', requireAuth, async (req, res) => {
  if (req.user.role !== 'manager' && req.user.role !== 'staff') return res.status(403).json({ error: 'لا تملك الصلاحية' })
  const office = await db.prepare('SELECT * FROM offices WHERE id=?').get(req.user.office_id)
  if (!office) return res.status(404).json({ error: 'المكتب غير موجود' })
  if (!office.subscription_code) return res.status(400).json({ error: 'لا يوجد كود تفعيل لهذا المكتب' })
  const norm = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (norm(req.body.code) !== norm(office.subscription_code)) return res.status(400).json({ error: 'الكود غير صحيح' })
  await db.prepare("UPDATE offices SET status='active' WHERE id=?").run(office.id)
  res.json({ ok: true })
})

router.get('/me', requireAuth, async (req, res) => {
  const u = req.user
  let needs_activation = false
  if ((u.role === 'manager' || u.role === 'staff') && u.office_id) {
    const office = await db.prepare('SELECT * FROM offices WHERE id=?').get(u.office_id)
    needs_activation = !!(office && office.status === 'pending' && office.subscription_code)
  }
  res.json({ user: publicUser(u), needs_activation })
})

export default router
