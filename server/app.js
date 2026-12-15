import express from 'express'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { db } from './db.js'
import authRouter from './routes/auth.js'
import adminRouter from './routes/admin.js'
import directoryRouter from './routes/directory.js'
import shipmentsRouter from './routes/shipments.js'
import trackingRouter from './routes/tracking.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const app = express()

app.use(express.json({ limit: '15mb' }))

// رؤوس أمان عامة + سياسة أمان المحتوى (CSP)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'same-origin')
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
  res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains')
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https:",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'"
  ].join('; '))
  next()
})

app.use('/api/auth', authRouter)
app.use('/api/admin', adminRouter)
app.use('/api/directory', directoryRouter)
app.use('/api/shipments', shipmentsRouter)
app.use('/api/tracking', trackingRouter)

// نبضة يومية: تمنع توقف قاعدة البيانات المجانية وتجعلها دافئة
app.get('/api/health', async (req, res) => {
  try {
    await db.prepare('SELECT 1 AS ok').get()
    res.json({ ok: true, t: new Date().toISOString() })
  } catch {
    res.json({ ok: false })
  }
})

app.use('/api', (req, res) => res.status(404).json({ error: 'المسار غير موجود' }))

const dist = path.join(__dirname, '..', 'public')
app.use(express.static(dist))
app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')))

export default app
