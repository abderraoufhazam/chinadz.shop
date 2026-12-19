// النسخ الاحتياطي الخارجي لـ ChinaDz
// يصدّر: (1) مخطط قاعدة البيانات كاملًا + البيانات، (2) ملفات Supabase Storage (photos + private)
// ثم يضغط (gzip) ويشفّر (AES-256-GCM) ويحفظ في مجلد خارجي محلي، مع سياسة احتفاظ وسجل.
//
// المتغيرات المطلوبة:
//   DATABASE_URL          اتصال PostgreSQL (للقراءة)
//   SUPABASE_URL          رابط مشروع Supabase
//   SUPABASE_SERVICE_KEY  مفتاح الخدمة (لجلب الملفات الخاصة)
//   BACKUP_KEY / BACKUP_KEY_FILE  مفتاح التشفير (32 بايت hex)
//   BACKUP_DIR            مجلد حفظ النسخ (افتراضي: chinadz-backups في مجلد العمل)
import pg from 'pg'
import fs from 'node:fs'
import path from 'node:path'
import { encrypt, gzip, sha256, getKey, loadEnv } from './backup-util.mjs'
import { uploadToR2, r2Retention } from './r2.mjs'

loadEnv()

const WS = 'C:/Users/user/Documents/deepseek-harness/default-workspace'
const BACKUP_DIR = process.env.BACKUP_DIR || path.join(WS, 'chinadz-backups')
const LOG_FILE = path.join(BACKUP_DIR, 'backup-log.json')
const LOCK_FILE = path.join(BACKUP_DIR, '.lock')

// منع تشغيل نسختين متزامنتين
if (fs.existsSync(LOCK_FILE)) {
  const age = Date.now() - fs.statSync(LOCK_FILE).mtimeMs
  if (age < 60 * 60 * 1000) { console.error('❌ عملية نسخ أخرى قيد التشغيل (قفل نشط)'); process.exit(2) }
}
fs.writeFileSync(LOCK_FILE, String(Date.now()))
const releaseLock = () => { try { fs.rmSync(LOCK_FILE, { force: true }) } catch {} }

const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 1 })
const q = (s, p) => db.query(s, p)

const SUPABASE_URL = process.env.SUPABASE_URL
const SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY

function typeOf(now) {
  const d = new Date(now)
  if (d.getDate() === 1) return 'monthly'
  if (d.getDay() === 1) return 'weekly' // الاثنين
  return 'daily'
}

function logEntry(entry) {
  const log = fs.existsSync(LOG_FILE) ? JSON.parse(fs.readFileSync(LOG_FILE, 'utf8')) : []
  log.unshift(entry)
  fs.writeFileSync(LOG_FILE, JSON.stringify(log, null, 2))
}

// ===== 1) تصدير مخطط قاعدة البيانات =====
async function dumpSchema() {
  const tables = (await q("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows.map(r => r.tablename)
  const cols = (await q(`SELECT c.relname AS table_name, a.attname AS column_name,
      pg_catalog.format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS not_null,
      pg_get_expr(d.adbin, d.adrelid) AS default_expr
    FROM pg_attribute a
    JOIN pg_class c ON c.oid=a.attrelid
    JOIN pg_namespace n ON n.oid=c.relnamespace
    LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
    WHERE n.nspname='public' AND a.attnum>0 AND NOT a.attisdropped AND c.relkind='r'
    ORDER BY c.relname, a.attnum`)).rows
  const cons = (await q(`SELECT conrelid::regclass::text AS table_name, conname, contype,
      pg_get_constraintdef(oid) AS def
    FROM pg_constraint WHERE connamespace = 'public'::regnamespace ORDER BY conname`)).rows
  const idx = (await q(`SELECT tablename, indexname, indexdef FROM pg_indexes
    WHERE schemaname='public' AND indexname NOT LIKE '%_pkey' ORDER BY tablename, indexname`)).rows
  const seq = (await q(`SELECT sequencename, last_value FROM pg_sequences WHERE schemaname='public'`)).rows

  const tableDefs = tables.map((t) => ({
    name: t,
    columns: cols.filter(c => c.table_name === t).map(c => ({ name: c.column_name, type: c.type, not_null: c.not_null, default: c.default_expr })),
    constraints: cons.filter(c => c.table_name === t).map(c => ({ name: c.conname, type: c.contype, def: c.def })),
    indexes: idx.filter(i => i.tablename === t).map(i => i.indexdef)
  }))
  return { tables: tableDefs, sequences: seq.map(s => ({ name: s.sequencename, last_value: s.last_value })) }
}

// ===== 2) تصدير البيانات =====
async function dumpData(tables) {
  const data = {}
  for (const t of tables) {
    const r = await q(`SELECT * FROM "${t}"`)
    data[t] = r.rows
  }
  return data
}

// ===== 3) جلب ملفات Storage (مع pagination + استكشاف المجلدات المتداخلة) =====
// ملاحظة أمنية: توقيعات الإثباتات تُحفظ في private/signatures/<office_id>/<uuid>.png (مجلدات متداخلة)،
// ولوجو/هوية المكاتب في photos/branding/؛ لذلك يجب السرد العودي وإلا فُقدت من النسخة الاحتياطية.
async function listObjects(bucket, prefix = '', depth = 0) {
  const out = []
  if (depth > 8) return out
  let offset = 0, limit = 1000
  while (true) {
    const r = await fetch(`${SUPABASE_URL}/storage/v1/object/list/${bucket}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix, limit, offset, sortBy: { column: 'name', order: 'asc' } })
    })
    if (!r.ok) throw new Error(`فشل سرد ${bucket}: ${r.status}`)
    const arr = await r.json()
    if (!Array.isArray(arr) || arr.length === 0) break
    for (const o of arr) {
      if (!o || !o.name) continue
      const full = prefix + o.name
      if (!o.id) {
        // مجلد (Supabase Storage يعيد id=null للمجلدات)
        out.push(...await listObjects(bucket, full + '/', depth + 1))
      } else {
        out.push({ name: full, metadata: o.metadata || null })
      }
    }
    if (arr.length < limit) break
    offset += limit
  }
  return out
}
async function downloadObject(bucket, name) {
  // محاولتان لتجاوز أخطاء الشبكة العابرة
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(`${SUPABASE_URL}/storage/v1/object/${bucket}/${name}`, {
        headers: { Authorization: `Bearer ${SERVICE_KEY}` }
      })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return Buffer.from(await r.arrayBuffer())
    } catch (e) {
      if (i === 1) throw e
      await new Promise((res) => setTimeout(res, 1500))
    }
  }
}
async function dumpStorage() {
  const result = {}
  for (const bucket of ['photos', 'private']) {
    let objs = []
    try { objs = await listObjects(bucket) } catch (e) { console.warn('⚠️', e.message) }
    const files = []
    for (const o of objs) {
      try {
        const buf = await downloadObject(bucket, o.name)
        files.push({ path: o.name, metadata: o.metadata, bytes: buf.toString('base64') })
      } catch (e) { console.warn('⚠️ فشل ملف', bucket, o.name, e.message) }
    }
    result[bucket] = { bucket, public: bucket === 'photos', files }
  }
  return result
}

async function main() {
  const started = Date.now()
  const type = typeOf(started)
  const ts = new Date(started).toISOString().replace(/[:.]/g, '-')
  let entry = { started_at: new Date(started).toISOString(), type, status: 'failed', error: null }

  try {
    // التحقق من مفتاح التشفير مسبقًا
    getKey()

    const schema = await dumpSchema()
    const data = await dumpData(schema.tables.map(t => t.name))
    const totalRows = Object.values(data).reduce((s, a) => s + a.length, 0)
    if (totalRows === 0) throw new Error('النسخ فارغ — فشل قراءة البيانات (أعد المحاولة)')
    const storage = SUPABASE_URL && SERVICE_KEY ? await dumpStorage() : { photos: { files: [] }, private: { files: [] } }

    const bundle = {
      version: 1,
      app: 'ChinaDz',
      created_at: new Date().toISOString(),
      database: { schema, data },
      storage
    }
    const json = Buffer.from(JSON.stringify(bundle), 'utf8')
    const gz = gzip(json)
    const enc = encrypt(gz)

    const name = `chinadz-backup-${ts}.enc`
    const filePath = path.join(BACKUP_DIR, name)
    fs.mkdirSync(BACKUP_DIR, { recursive: true })
    fs.writeFileSync(filePath, enc)

    // الرفع إلى Cloudflare R2 (إن كانت المتغيرات مضبوطة) — المفتاح لا يُرفع أبدًا
    let upload = { status: 'skipped', reason: 'R2 غير مكوّن' }
    const r2creds = {
      endpoint: process.env.R2_ENDPOINT, bucket: process.env.R2_BUCKET,
      R2_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY
    }
    const r2Ready = r2creds.endpoint && r2creds.bucket && r2creds.R2_ACCESS_KEY_ID && r2creds.R2_SECRET_ACCESS_KEY
    if (r2Ready) {
      try {
        const key = `${type}/${name}`
        await uploadToR2({ endpoint: r2creds.endpoint, bucket: r2creds.bucket, key, body: enc }, r2creds)
        const removed = await r2Retention({ endpoint: r2creds.endpoint, bucket: r2creds.bucket }, r2creds)
        upload = { status: 'uploaded', bucket: r2creds.bucket, key, retention_removed: removed }
        console.log(`   ☁️ رُفعت إلى R2: ${r2creds.bucket}/${key} (حُذف ${removed} زائد)`)
      } catch (e) {
        upload = { status: 'upload_failed', reason: String(e.message || e) }
        console.warn('   ⚠️ فشل رفع R2:', upload.reason)
      }
    }

    const meta = {
      type, created_at: new Date().toISOString(), file: name,
      size_bytes: enc.length, sha256: sha256(enc),
      tables: schema.tables.length,
      rows: Object.values(data).reduce((s, a) => s + a.length, 0),
      photos: storage.photos?.files?.length || 0,
      private: storage.private?.files?.length || 0,
      upload
    }
    fs.writeFileSync(filePath + '.meta.json', JSON.stringify(meta, null, 2))

    entry = { ...meta, status: 'success', duration_ms: Date.now() - started }
    console.log(`✅ نسخة ${type}: ${name}`)
    console.log(`   الجداول: ${meta.tables} | الصفوف: ${meta.rows} | صور عامة: ${meta.photos} | خاصة: ${meta.private} | الحجم: ${(meta.size_bytes / 1024).toFixed(1)} ك.ب | sha256: ${meta.sha256.slice(0, 16)}…`)

    applyRetention()
  } catch (e) {
    entry.error = String(e.message || e)
    console.error('❌ فشل النسخ:', entry.error)
    process.exitCode = 1
  } finally {
    logEntry(entry)
    await db.end()
    releaseLock()
  }
}

// سياسة الاحتفاظ: 30 يومية + 12 أسبوعية + 12 شهرية
function applyRetention() {
  const metas = fs.readdirSync(BACKUP_DIR).filter(f => f.endsWith('.meta.json'))
    .map(f => { try { return { file: f, ...JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, f), 'utf8')) } } catch { return null } })
    .filter(Boolean)
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
  const keep = { daily: 30, weekly: 12, monthly: 12 }
  const kept = { daily: 0, weekly: 0, monthly: 0 }
  for (const m of metas) {
    const k = keep[m.type] ?? 30
    if (kept[m.type] < k) { kept[m.type]++ ; continue }
    // حذف الزائد
    const enc = m.file.replace('.meta.json', '')
    try { fs.rmSync(path.join(BACKUP_DIR, m.file), { force: true }); fs.rmSync(path.join(BACKUP_DIR, enc), { force: true }); console.log('  🗑️ حذف زائد:', m.type, m.created_at.slice(0, 10)) } catch {}
  }
}

main()
