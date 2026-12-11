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
