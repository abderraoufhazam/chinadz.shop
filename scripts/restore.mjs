// استعادة نسخة احتياطية ChinaDz
// الاستخدام: node scripts/restore.mjs <backup.enc> [--schema=اسم] [--restore-storage]
//   --schema           المخطط الهدف (افتراضي public) — للاختبار استخدم v2_restore_test
//   --restore-storage  إعادة رفع الملفات إلى Storage (اختياري)
import pg from 'pg'
import fs from 'node:fs'
import { decrypt, gunzip, loadEnv } from './backup-util.mjs'

loadEnv()

const args = process.argv.slice(2)
const file = args.find(a => a.endsWith('.enc'))
const schemaArg = args.find(a => a.startsWith('--schema='))
const TARGET = schemaArg ? schemaArg.split('=')[1] : 'public'
const restoreStorage = args.includes('--restore-storage')

if (!file) { console.error('الاستخدام: node scripts/restore.mjs <backup.enc> [--schema=name]'); process.exit(1) }

const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 1 })
const q = (s, p) => db.query(s, p)

const enc = fs.readFileSync(file)
const gz = decrypt(enc)
const bundle = JSON.parse(gunzip(gz).toString('utf8'))
const { schema, data } = bundle.database

async function main() {
  if (TARGET !== 'public') await q(`CREATE SCHEMA IF NOT EXISTS "${TARGET}"`)
  await q(`SET search_path TO "${TARGET}", public`)

  const counts = {}
  for (const t of schema.tables) {
    const pk = t.constraints.find(c => c.type === 'p')
    const colDefs = t.columns.map(c =>
      `"${c.name}" ${c.type}${c.not_null ? ' NOT NULL' : ''}${c.default ? ' DEFAULT ' + c.default : ''}`
    ).join(', ')
    const pkSql = pk ? `, PRIMARY KEY ${pk.def.replace(/PRIMARY KEY\s*/i, '')}` : ''
    await q(`CREATE TABLE "${TARGET}"."${t.name}" (${colDefs}${pkSql})`)
  }
  // إدخال البيانات أولًا (قبل القيود لتجنب تعارض ترتيب FK)
  for (const t of schema.tables) {
    const rows = data[t.name] || []
    const cols = t.columns.map(c => c.name)
    for (const row of rows) {
      const vals = cols.map(cn => row[cn] === undefined ? null : row[cn])
      const ph = cols.map((_, i) => `$${i + 1}`).join(', ')
      await q(`INSERT INTO "${TARGET}"."${t.name}" (${cols.map(c => `"${c}"`).join(', ')}) VALUES (${ph})`, vals)
    }
    counts[t.name] = rows.length
  }
  // إضافة القيود (unique/fk/check) بعد البيانات
  for (const t of schema.tables) {
    for (const c of t.constraints) {
      if (c.type === 'p') continue
      if (c.type === 'f' || c.type === 'u' || c.type === 'c') {
        try { await q(`ALTER TABLE "${TARGET}"."${t.name}" ADD CONSTRAINT "${c.name}" ${c.def}`) } catch (e) { console.warn('⚠️ قيد', c.name, e.message.slice(0, 60)) }
      }
    }
  }
  // التسلسلات
  if (TARGET === 'public') {
    for (const s of schema.sequences) {
      if (s.last_value != null) {
        try { await q(`SELECT setval('${s.name}', ${s.last_value}, true)`) } catch {}
      }
    }
  }
  console.log('✅ تمت الاستعادة إلى المخطط:', TARGET)
  for (const [t, c] of Object.entries(counts)) console.log(`   ${t} = ${c}`)

  if (restoreStorage && bundle.storage) {
    console.log('⚠️ إعادة رفع الملفات إلى Storage تتطلب SUPABASE_SERVICE_KEY — تُنفَّذ لاحقًا أو يدويًا.')
  }
  await db.end()
}
main().catch(async (e) => { console.error('❌ فشل الاستعادة:', e.message); await db.end(); process.exit(1) })
