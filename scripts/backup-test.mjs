// اختبار النسخ والاستعادة الحقيقي (على مخطط منفصل v2_restore_test، دون لمس الإنتاج)
import { spawnSync } from 'node:child_process'
import pg from 'pg'
import fs from 'node:fs'
import path from 'node:path'
import { decrypt, gunzip, sha256, loadEnv } from './backup-util.mjs'

loadEnv()

const WS = 'C:/Users/user/Documents/deepseek-harness/default-workspace'
const BACKUP_DIR = process.env.BACKUP_DIR || path.join(WS, 'chinadz-backups')
const TEST_SCHEMA = 'v2_restore_test'
const node = process.env.NODE_BIN || process.execPath

const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 1 })
const q = (s, p) => db.query(s, p)
const P = (n, ok, extra = '') => console.log((ok ? '  ✅' : '  ❌'), n, extra)

function run(script, args = []) {
  const r = spawnSync(node, [script, ...args], { cwd: process.cwd(), env: process.env, stdio: 'inherit' })
  if (r.error) console.error('  ⚠️ spawn error:', r.error.message)
  return r.status
}

async function main() {
  // 1) تشغيل نسخة جديدة
  console.log('1) إنشاء نسخة جديدة…')
  const bstatus = run('scripts/backup.mjs')
  if (bstatus !== 0) { P('إنشاء نسخة', false); process.exit(1) }
  P('إنشاء نسخة', true)

  // 2) تحديد أحدث نسخة
  const metas = fs.readdirSync(BACKUP_DIR).filter(f => f.endsWith('.meta.json')).sort().reverse()
  const metaFile = metas[0]
  const meta = JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, metaFile), 'utf8'))
  const encFile = path.join(BACKUP_DIR, meta.file)
  console.log('   أحدث نسخة:', meta.file, '| النوع:', meta.type)

  // 3) التحقق من السلامة (sha256)
  const enc = fs.readFileSync(encFile)
  P('سلامة الملف (sha256 مطابق)', sha256(enc) === meta.sha256)

  // 4) فك التشفير + فحص المحتوى
  const bundle = JSON.parse(gunzip(decrypt(enc)).toString('utf8'))
  const tables = bundle.database.schema.tables
  const photos = (bundle.storage.photos?.files || []).length
  const priv = (bundle.storage.private?.files || []).length
  P('فك التشفير + قراءة المحتوى', true)
  P('عدد الجداول = ' + tables.length, tables.length >= 14, 'أقل من 14!')
  P('الملفات: عام=' + photos + ' خاص=' + priv, photos > 0 && priv > 0, 'ملفات ناقصة')

  // 5) استعادة إلى مخطط منفصل
  console.log('2) استعادة إلى مخطط', TEST_SCHEMA, '…')
  const rstatus = run('scripts/restore.mjs', [encFile, '--schema=' + TEST_SCHEMA])
  if (rstatus !== 0) { P('استعادة', false); process.exit(1) }

  // 6) مقارنة عدد الصفوف
  console.log('3) مقارنة الصفوف بين المصدر والمستعاد…')
  let allMatch = true
  for (const t of tables) {
    const src = (await q(`SELECT COUNT(*)::int c FROM public."${t.name}"`)).rows[0].c
    const dst = (await q(`SELECT COUNT(*)::int c FROM "${TEST_SCHEMA}"."${t.name}"`)).rows[0].c
    const ok = src === dst
    if (!ok) allMatch = false
    console.log((ok ? '   ✅' : '   ❌'), t.name, 'المصدر', src, '/ المستعاد', dst)
  }
  P('تطابق عدد الصفوف في كل الجداول', allMatch)

  // 7) التحقق من المفاتيح الخارجية مستعادة
  const fkCount = (await q(`SELECT COUNT(*)::int c FROM pg_constraint WHERE connamespace='${TEST_SCHEMA}'::regnamespace AND contype='f'`)).rows[0].c
  P('عدد المفاتيح الخارجية المستعادة = ' + fkCount, fkCount > 0)

  // 8) تنظيف المخطط الاختباري
  await q(`DROP SCHEMA IF EXISTS "${TEST_SCHEMA}" CASCADE`)
  console.log('   🧹 حُذف المخطط الاختباري', TEST_SCHEMA)

  console.log('\n=== النتيجة: اكتمل اختبار النسخ/الاستعادة ===')
  await db.end()
}
main().catch(async (e) => { console.error('❌', e.message); try { await q(`DROP SCHEMA IF EXISTS "${TEST_SCHEMA}" CASCADE`) } catch {}; await db.end(); process.exit(1) })
