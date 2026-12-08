import express from 'express'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { UPLOAD_DIR } from './util.js'
import authRouter from './routes/auth.js'
import adminRouter from './routes/admin.js'
import directoryRouter from './routes/directory.js'
import shipmentsRouter from './routes/shipments.js'
import trackingRouter from './routes/tracking.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const app = express()

app.use(express.json({ limit: '15mb' }))
app.use('/uploads', express.static(UPLOAD_DIR))

app.use('/api/auth', authRouter)
app.use('/api/admin', adminRouter)
app.use('/api/directory', directoryRouter)
app.use('/api/shipments', shipmentsRouter)
app.use('/api/tracking', trackingRouter)

app.use('/api', (req, res) => res.status(404).json({ error: 'المسار غير موجود' }))

const dist = path.join(__dirname, '..', 'client', 'dist')
app.use(express.static(dist))
app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')))

const PORT = process.env.PORT || 3000
app.listen(PORT, () => {
  console.log(`ChinaDz running on http://localhost:${PORT}`)
})
