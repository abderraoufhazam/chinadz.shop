import { Router } from 'express'
import jwt from 'jsonwebtoken'
import crypto from 'node:crypto'
import { db, audit } from '../db.js'
import { requireAuth, signToken, invalidateSessions, SECRET } from '../auth.js'
import { verifyTotp } from '../totp.js'
import { subscriptionStatus } from '../subscription.js'
import { hashPassword, verifyPassword, uid, makeCode, saveImage } from '../util.js'
import { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, BASE_URL } from '../config.js'

const router = Router()
const IS_PROD = process.env.NODE_ENV === 'production'

// ===== حماية من المحاولات المتكررة (ذرّية على قاعدة البيانات — تعمل عبر كل النسخ) =====
// تُرجع true إذا تجاوز العدد الحد المسموح في النافذة الزمنية. العدد الجديد يُحسب ذرّيًا بـ ON CONFLICT.
async function tooMany(key, max = 12, windowMs = 10 * 60 * 1000) {
  const row = await db.prepare(
    `INSERT INTO rate_limits (key, count, first_at) VALUES (?,1,now())
     ON CONFLICT (key) DO UPDATE SET
       count = CASE WHEN rate_limits.first_at < now() - (? * interval '1 millisecond') THEN 1 ELSE rate_limits.count + 1 END,
       first_at = CASE WHEN rate_limits.first_at < now() - (? * interval '1 millisecond') THEN now() ELSE rate_limits.first_at END
     RETURNING count`
  ).get(key, windowMs, windowMs)
  return Number(row?.count || 0) > max
}
const clientIp = (req) => String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim()
const safeEqual = (a, b) => {
  const x = Buffer.from(String(a))
  const y = Buffer.from(String(b))
  if (!x.length || x.length !== y.length) return false
  return crypto.timingSafeEqual(x, y)
}
// حد التسجيل: 20 محاولة/ساعة لكل IP (يمنع إغراق الحسابات/المكاتب المعلقة)
async function registerLimited(req, res) {
  if (await tooMany('register:' + clientIp(req), 20, 60 * 60 * 1000)) {
    res.status(429).json({ error: 'محاولات تسجيل كثيرة — حاول لاحقًا' })
    return true
  }
  return false
}

const normPhone = (p) => String(p || '').replace(/[\s-]/g, '')
const validCnPhone = (p) => /^(?:\+86|0086)?1[3-9]\d{9}$/.test(p)
const validDzPhone = (p) => /^(?:\+213|00213|0)?[5-7]\d{8}$/.test(p)

export function publicUser(u) {
  return {
    id: u.id,
    role: u.role,
    office_id: u.office_id,
    branch: u.branch,
    name: u.name,
    username: u.username,
    phone: u.phone,
    phone_china: u.phone_china,
    phone_algeria: u.phone_algeria,
    email: u.email,
    member_code: u.member_code,
    passport: u.passport,
    wilaya: u.wilaya,
    commune: u.commune,
    neighborhood: u.neighborhood
  }
}

async function publicUserWithOffice(u) {
  const pu = publicUser(u)
  if (u.office_id) {
    const office = await db.prepare('SELECT id, name, logo, phone, brand_primary, brand_secondary, brand_cover, brand_whatsapp, brand_address, brand_welcome, brand_show_contact FROM offices WHERE id=?').get(u.office_id)
    if (office) pu.office = office
  }
  return pu
}

// ===== تسجيل مسافر (بريد + كلمة سر) =====
router.post('/register', async (req, res) => {
  try {
    if (await registerLimited(req, res)) return
    const { email, password, name, phone_china, phone_algeria, passport, wilaya, commune, neighborhood, phone } = req.body
    if (!email || !password || !name || !passport) return res.status(400).json({ error: 'املأ كل الحقول المطلوبة' })
    if (String(password).length < 6) return res.status(400).json({ error: 'كلمة السر 6 أحرف على الأقل' })
    const em = String(email).toLowerCase().trim()
    if (await db.prepare('SELECT * FROM users WHERE email=?').get(em)) return res.status(409).json({ error: 'هذا البريد مسجّل مسبقًا' })
    const hash = await hashPassword(String(password))
    const id = uid()
    const memberCode = makeCode('TRV')
    await db.prepare(
      'INSERT INTO users (id, role, name, phone, phone_china, phone_algeria, email, password_hash, passport, member_code, wilaya, commune, neighborhood) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)'
    ).run(id, 'traveler', String(name), phone_algeria || phone_china || phone || null, phone_china || null, phone_algeria || null, em, hash, String(passport), memberCode, wilaya || null, commune || null, neighborhood || null)
    const user = await db.prepare('SELECT * FROM users WHERE id=?').get(id)
    res.json({ token: signToken(user), user: publicUser(user) })
  } catch (e) { console.error('[register]', e?.code || e?.message); res.status(500).json({ error: 'تعذر إتمام التسجيل — حاول لاحقًا' }) }
})

// ===== تسجيل مكتب (بريد + كلمة سر) =====
router.post('/register-office', async (req, res) => {
  try {
    if (await registerLimited(req, res)) return
    const { email, password, name, office_name, phone_china, phone_algeria, wilaya, commune } = req.body
    if (!email || !password || !name || !office_name || !phone_china || !phone_algeria) return res.status(400).json({ error: 'املأ كل الحقول الإلزامية' })
    if (String(password).length < 6) return res.status(400).json({ error: 'كلمة السر 6 أحرف على الأقل' })
    const em = String(email).toLowerCase().trim()
    if (await db.prepare('SELECT * FROM users WHERE email=?').get(em)) return res.status(409).json({ error: 'هذا البريد مسجّل مسبقًا' })
    const officeId = uid()
    await db.prepare('INSERT INTO offices (id, name, phone, algeria_phone, wilaya, commune, status) VALUES (?,?,?,?,?,?,?)')
      .run(officeId, office_name, phone_china || null, phone_algeria || null, wilaya || null, commune || null, 'pending')
    const hash = await hashPassword(String(password))
    await db.prepare('INSERT INTO users (id, role, office_id, branch, name, phone, phone_china, phone_algeria, email, password_hash) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(uid(), 'manager', officeId, 'all', String(name), phone_algeria || null, phone_china || null, phone_algeria || null, em, hash)
    res.json({ ok: true, message: 'تم إنشاء حساب مكتبك — بانتظار موافقة الإدارة' })
  } catch (e) { console.error('[register-office]', e?.code || e?.message); res.status(500).json({ error: 'تعذر إتمام التسجيل — حاول لاحقًا' }) }
})

// ===== تسجيل عبر Google (يُستدعى بعد عودة البريد من Google) =====
router.post('/register-google', async (req, res) => {
  try {
    if (await registerLimited(req, res)) return
    const { google_token, type, name, office_name, phone_china, phone_algeria, passport, wilaya, commune, neighborhood, logo } = req.body
    let claims
    try { claims = jwt.verify(String(google_token || ''), SECRET) } catch { return res.status(400).json({ error: 'انتهت صلاحية التحقق من Google، أعد المحاولة' }) }
    const email = String(claims.email || '').toLowerCase().trim()
    if (!email) return res.status(400).json({ error: 'بريد Google غير صالح' })

    // 1) منع تكرار Gmail
    if (await db.prepare('SELECT * FROM users WHERE email=?').get(email)) return res.status(409).json({ error: 'هذا البريد (Gmail) مسجّل مسبقًا — سجّل الدخول بدلًا من ذلك' })

    // 2) التحقق من صحة أرقام الهواتف
    const cz = normPhone(phone_china)
    const dz = normPhone(phone_algeria)
    if (!validCnPhone(cz)) return res.status(400).json({ error: 'رقم الهاتف الصيني غير صحيح (مثال: 13812345678)' })
    if (!validDzPhone(dz)) return res.status(400).json({ error: 'رقم الهاتف الجزائري غير صحيح (مثال: 0551234567)' })

    // 3) منع تكرار أرقام الهواتف
    const dupPhone = await db.prepare('SELECT * FROM users WHERE phone_china IN (?,?) OR phone_algeria IN (?,?)').get(cz, dz, cz, dz)
    if (dupPhone) return res.status(409).json({ error: 'أحد أرقام الهاتف مسجّل مسبقًا' })

    // 4) منع تكرار الاسم
    if (await db.prepare('SELECT * FROM users WHERE TRIM(name)=?').get(String(name || '').trim())) return res.status(409).json({ error: 'هذا الاسم مسجّل مسبقًا' })

    const t = type === 'office' || claims.type === 'office' ? 'office' : 'traveler'
    if (t === 'traveler') {
      if (!name || !passport) return res.status(400).json({ error: 'املأ الاسم ورقم الجواز' })
      const id = uid()
      const memberCode = makeCode('TRV')
      await db.prepare(
        'INSERT INTO users (id, role, name, phone, phone_china, phone_algeria, email, password_hash, passport, member_code, wilaya, commune, neighborhood) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)'
      ).run(id, 'traveler', String(name).trim(), dz || cz || null, cz || null, dz || null, email, '', String(passport), memberCode, wilaya || null, commune || null, neighborhood || null)
      const user = await db.prepare('SELECT * FROM users WHERE id=?').get(id)
      return res.json({ token: signToken(user), user: publicUser(user) })
    }
    if (!name || !office_name) return res.status(400).json({ error: 'املأ كل الحقول' })
    const officeId = uid()
    let logoData = null
    if (logo) { try { logoData = await saveImage(String(logo)) } catch {} }
    await db.prepare('INSERT INTO offices (id, name, phone, algeria_phone, wilaya, commune, logo, status) VALUES (?,?,?,?,?,?,?,?)')
      .run(officeId, office_name, cz || null, dz || null, wilaya || null, commune || null, logoData, 'pending')
    await db.prepare('INSERT INTO users (id, role, office_id, branch, name, phone, phone_china, phone_algeria, email, password_hash) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(uid(), 'manager', officeId, 'all', String(name).trim(), dz || null, cz || null, dz || null, email, '')
    res.json({ ok: true, message: 'تم إنشاء حساب مكتبك — بانتظار موافقة الإدارة' })
  } catch (e) { console.error('[register-google]', e?.code || e?.message); res.status(500).json({ error: 'تعذر إتمام التسجيل — حاول لاحقًا' }) }
})

// ===== تسجيل الدخول =====
router.post('/login', async (req, res) => {
  try {
    const ip = clientIp(req)
    // سقف عام لكل IP (لا يُصفَّر بنجاح تسجيل دخول — يمنع إعادة تعيين العدّاد بحساب خاص)
    if (await tooMany('login-ip:' + ip, 60, 10 * 60 * 1000)) return res.status(429).json({ error: 'محاولات كثيرة — انتظر بضع دقائق ثم حاول مجددًا' })
    const identifier = String((req.body.phone ?? req.body.email ?? req.body.username) || '').trim()
    const secretInput = identifier.toLowerCase()
    const adminSecret = String(process.env.ADMIN_SECRET || '').toLowerCase()
    const adminSecretOk = !!adminSecret && safeEqual(secretInput, adminSecret)
    if (adminSecretOk) {
      // حد مستقل لمحاولات الإدارة (لا يتأثر بأي تسجيل دخول عادي ولا يُصفَّر)
      if (await tooMany('admin-login:' + ip, 8, 15 * 60 * 1000)) return res.status(429).json({ error: 'محاولات كثيرة — انتظر بضع دقائق ثم حاول مجددًا' })
      const totpSecret = process.env.ADMIN_TOTP_SECRET || ''
      if (IS_PROD && !totpSecret) return res.status(503).json({ error: 'دخول الإدارة غير مُهيّأ — راجع إعدادات الخادم' })
      const admin = await db.prepare("SELECT * FROM users WHERE role='admin'").get()
      if (!admin) return res.status(401).json({ error: 'بيانات الدخول غير صحيحة' })
      // عامل ثانٍ إلزامي في الإنتاج (وإن فُعّل في أي بيئة): TOTP
      if (totpSecret) {
        const code = String(req.body.code || '').trim()
        if (!verifyTotp(totpSecret, code)) {
          await audit(admin, 'auth.admin_2fa_fail', 'login', admin.id, { ip }).catch(() => {})
          return res.status(401).json({ error: 'بيانات الدخول غير صحيحة' })
        }
      }
      await audit(admin, 'auth.admin_secret', 'login', admin.id, { ip }).catch(() => {})
      return res.json({ token: signToken(admin, { via: 'admin' }), user: publicUser(admin) })
    }
    // حد مستقل لكل (IP + معرّف) — يُصفَّر فقط عند نجاح دخول نفس المعرّف (لا يفتح تخمين حساب آخر)
    const idKey = 'login-id:' + ip + ':' + identifier.toLowerCase()
    if (await tooMany(idKey, 10, 10 * 60 * 1000)) return res.status(429).json({ error: 'محاولات كثيرة — انتظر بضع دقائق ثم حاول مجددًا' })
    const user = await db.prepare('SELECT * FROM users WHERE username = ? OR phone = ? OR email = ?').get(identifier, identifier, identifier.toLowerCase())
    // حساب الإدارة لا يدخل بكلمة مرور إطلاقًا — فقط بالسر + TOTP (يمنع تجاوز 2FA بكلمة مرور seed)
    if (!user || !['manager', 'staff', 'traveler'].includes(user.role)) {
      await audit({}, 'auth.failed', 'login', identifier, { ip }).catch(() => {})
      return res.status(401).json({ error: 'بيانات الدخول غير صحيحة' })
    }
    if (!(await verifyPassword(String(req.body.password || ''), user.password_hash))) {
      await audit(user, 'auth.failed', 'login', identifier, { ip }).catch(() => {})
      return res.status(401).json({ error: 'بيانات الدخول غير صحيحة' })
    }
    await db.prepare('DELETE FROM rate_limits WHERE key=?').run(idKey).catch(() => {})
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
    const st = (user.role === 'manager' || user.role === 'staff') && user.branch !== 'algeria' && user.office_id
      ? await subscriptionStatus(user.office_id)
      : { status: null, subscription: null, days_left: 0 }
    res.json({ token: signToken(user), user: await publicUserWithOffice(user), needs_activation, activation_ready: needs_activation, subscription_status: st.status, subscription: st.subscription, days_left: st.days_left || 0 })
  } catch (e) {
    console.error('[login]', e?.code || e?.message)
    res.status(500).json({ error: 'خطأ في الخادم — حاول لاحقًا' })
  }
})

// ===== Google OAuth: بدء العملية =====
router.get('/google', (req, res) => {
  if (!GOOGLE_CLIENT_ID) return res.status(500).send('Google login غير مُهيّأ — أضف GOOGLE_CLIENT_ID')
  const mode = req.query.mode === 'register' ? 'register' : 'login'
  const type = req.query.type === 'office' ? 'office' : 'traveler'
  const state = jwt.sign({ mode, type, n: crypto.randomBytes(8).toString('hex') }, SECRET, { expiresIn: '10m' })
  const redirect = `${BASE_URL}/api/auth/google/callback`
  const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: redirect,
    response_type: 'code',
    scope: 'openid email profile',
    prompt: 'select_account',
    state
  }).toString()
  res.redirect(url)
})

// ===== Google OAuth: العودة من Google =====
router.get('/google/callback', async (req, res) => {
  try {
    const { code, state } = req.query
    if (!code || !state) return res.redirect('/login')
    let intent = null
    try { intent = jwt.verify(String(state), SECRET) } catch { return res.redirect('/login') }
    if (!intent || !['login', 'register'].includes(intent.mode)) return res.redirect('/login')
    const mode = intent.mode
    const type = intent.type === 'office' ? 'office' : 'traveler'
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
    const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${tokens.access_token}` } })
    const info = await infoRes.json()
    const email = String(info.email || '').toLowerCase().trim()
    if (!email) return res.redirect('/login')
    // لا نقبل بريد Google غير موثّق (يمنع انتحال بريد حساب آخر)
    if (!(info.email_verified === true || info.verified_email === true)) return res.redirect('/login?google_err=unverified')
    if (mode === 'register') {
      const regToken = jwt.sign({ email, name: info.name || '', type }, SECRET, { expiresIn: '15m' })
      return res.redirect(`/login?google_reg=${encodeURIComponent(regToken)}`)
    }
    let user = await db.prepare('SELECT * FROM users WHERE email=?').get(email)
    if (!user) {
      const id = uid()
      const memberCode = makeCode('TRV')
      await db.prepare('INSERT INTO users (id, role, name, email, member_code, password_hash) VALUES (?,?,?,?,?,?)')
        .run(id, 'traveler', String(info.name || email), email, memberCode, '')
      user = await db.prepare('SELECT * FROM users WHERE id=?').get(id)
    } else {
      // حماية الحسابات الحساسة: الإدارة لا تدخل عبر Google، وأصحاب كلمات السر يستخدمونها (منع pre-hijack وتجاوز TOTP)
      if (user.role === 'admin') return res.redirect('/login?google_err=admin')
      if (String(user.password_hash || '').length > 0) return res.redirect('/login?google_err=password')
      if (user.status === 'rejected' || user.status === 'pending') return res.redirect('/login?google_err=blocked')
      if (user.office_id) {
        const office = await db.prepare('SELECT id, status FROM offices WHERE id=?').get(user.office_id)
        if (!office || office.status === 'rejected') return res.redirect('/login?google_err=blocked')
      }
    }
    res.redirect(`/?token=${encodeURIComponent(signToken(user))}`)
  } catch (e) {
    res.redirect('/login')
  }
})

// ===== التفعيل =====
router.post('/activate', requireAuth, async (req, res) => {
  if (await tooMany(`activate:${req.user.id}`, 10, 10 * 60 * 1000)) return res.status(429).json({ error: 'محاولات كثيرة — انتظر قليلًا' })
  if (req.user.role !== 'manager' && req.user.role !== 'staff') return res.status(403).json({ error: 'لا تملك الصلاحية' })
  const office = await db.prepare('SELECT * FROM offices WHERE id=?').get(req.user.office_id)
  if (!office) return res.status(404).json({ error: 'المكتب غير موجود' })
  if (office.status === 'active') return res.status(400).json({ error: 'المكتب مفعّل بالفعل' })
  // التفعيل الذاتي مسموح للمكتب المعلّق فقط — لا يُستخدم لإلغاء رفض إداري أو إعادة تفعيل مكتب
  if (office.status !== 'pending') return res.status(403).json({ error: 'لا يمكن تفعيل هذا المكتب — راجع الإدارة' })
  if (!office.subscription_code) return res.status(400).json({ error: 'لا يوجد كود تفعيل لهذا المكتب' })
  const norm = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (norm(req.body.code) !== norm(office.subscription_code)) return res.status(400).json({ error: 'الكود غير صحيح' })
  // التفعيل مرة واحدة: تُمسح الحالة إلى active ويُستهلك الكود (لا يمكن إعادة استخدامه)
  const r = await db.prepare("UPDATE offices SET status='active', subscription_code=NULL WHERE id=? AND status='pending' AND subscription_code=?").run(office.id, office.subscription_code)
  if (!r.changes) return res.status(409).json({ error: 'تعذّر التفعيل — أعد المحاولة' })
  await audit(req.user, 'office.activate', 'office', office.id).catch(() => {})
  res.json({ ok: true })
})

// ===== بياناتي =====
router.get('/me', requireAuth, async (req, res) => {
  const u = req.user
  let needs_activation = false
  let activation_ready = false
  if ((u.role === 'manager' || u.role === 'staff') && u.office_id) {
    const office = await db.prepare('SELECT * FROM offices WHERE id=?').get(u.office_id)
    // أي مكتب معلّق يجب تفعيله قبل استخدام المنصة (سواء صدر الكود أم لا)
    needs_activation = !!(office && office.status === 'pending')
    activation_ready = !!(office && office.status === 'pending' && office.subscription_code)
  }
  // حالة الاشتراك للمكتب الصيني
  let subscription_status = null
  let subscription = null
  let days_left = 0
  if ((u.role === 'manager' || u.role === 'staff') && u.branch !== 'algeria' && u.office_id) {
    const st = await subscriptionStatus(u.office_id)
    subscription_status = st.status
    subscription = st.subscription
    days_left = st.days_left || 0
  }
  res.json({ user: await publicUserWithOffice(u), needs_activation, activation_ready, subscription_status, subscription, days_left })
})

// ===== تغيير كلمة السر (يتطلب القديمة) =====
router.post('/change-password', requireAuth, async (req, res) => {
  if (await tooMany(`change-pw:${req.user.id}`, 10, 10 * 60 * 1000)) return res.status(429).json({ error: 'محاولات كثيرة — انتظر قليلًا' })
  const { old_password, new_password } = req.body
  if (!(await verifyPassword(String(old_password || ''), req.user.password_hash))) {
    return res.status(400).json({ error: 'كلمة السر القديمة غير صحيحة' })
  }
  if (String(new_password || '').length < 6) return res.status(400).json({ error: 'كلمة السر الجديدة 6 أحرف على الأقل' })
  const hash = await hashPassword(String(new_password))
  await db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hash, req.user.id)
  await invalidateSessions(req.user.id)
  await audit(req.user, 'auth.password_change', 'user', req.user.id).catch(() => {})
  res.json({ ok: true })
})

// ===== تغيير رقم الهاتف =====
router.post('/change-phone', requireAuth, async (req, res) => {
  const oldP = normPhone(req.body.old_phone)
  const newP = normPhone(req.body.new_phone)
  if (!oldP || !newP) return res.status(400).json({ error: 'أدخل الرقم القديم والجديد' })
  const curCn = normPhone(req.user.phone_china)
  const curDz = normPhone(req.user.phone_algeria)
  const curMain = normPhone(req.user.phone)
  let field = null
  if (curCn && oldP === curCn) field = 'phone_china'
  else if (curDz && oldP === curDz) field = 'phone_algeria'
  else if (curMain && oldP === curMain) field = 'phone'
  if (!field) return res.status(400).json({ error: 'الرقم القديم غير مطابق لأرقامك الحالية' })
  if (field === 'phone_china' && !validCnPhone(newP)) return res.status(400).json({ error: 'رقم الصين غير صحيح (مثال: 13812345678)' })
  if (field === 'phone_algeria' && !validDzPhone(newP)) return res.status(400).json({ error: 'رقم الجزائر غير صحيح (مثال: 0551234567)' })
  if (field === 'phone' && !validCnPhone(newP) && !validDzPhone(newP)) return res.status(400).json({ error: 'رقم غير صحيح' })
  const dup = await db.prepare('SELECT * FROM users WHERE (phone=? OR phone_china=? OR phone_algeria=?) AND id<>?').get(newP, newP, newP, req.user.id)
  if (dup) return res.status(409).json({ error: 'هذا الرقم مسجّل لحساب آخر' })
  await db.prepare(`UPDATE users SET ${field}=? WHERE id=?`).run(newP, req.user.id)
  await audit(req.user, 'auth.phone_change', 'user', req.user.id, { field }).catch(() => {})
  res.json({ ok: true })
})

export default router
