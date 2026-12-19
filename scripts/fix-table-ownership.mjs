// إصلاح ملكية جداول قاعدة البيانات لدور التطبيق (chinadz_app) — يُشغَّل بدور postgres بعد أي ترحيل/اختبار محلي
// السبب: تطبيق Vercel يتصل بدور chinadz_app؛ أي جدول يُنشأ محليًا بدور postgres يجب نقل ملكيته إليه.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url))
for (const line of fs.readFileSync(path.resolve(here, '..', '..', '.chinadz-secrets', 'backup.env'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/)
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
}
const pg = (await import('pg')).default
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 1 })
const APP_ROLE = process.env.APP_DB_ROLE || 'chinadz_app'
const tables = (await db.query("SELECT tablename, tableowner FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows
const need = tables.filter((t) => t.tableowner !== APP_ROLE)
for (const t of need) {
  await db.query(`ALTER TABLE public."${t.tablename}" OWNER TO "${APP_ROLE}"`)
  console.log(`نُقلت ملكية ${t.tablename}: ${t.tableowner} → ${APP_ROLE}`)
}
if (!need.length) console.log('جميع الجداول مملوكة بالفعل لدور التطبيق:', APP_ROLE)
const check = (await db.query("SELECT tablename, tableowner FROM pg_tables WHERE schemaname='public' AND tableowner <> $1", [APP_ROLE])).rows
console.log('جداول ما زالت بغير ملكية التطبيق:', check.length)
const priv = (await db.query(`SELECT
  has_table_privilege($1,'evidence','SELECT,INSERT,UPDATE,DELETE') AS ev_dml,
  has_table_privilege($1,'signature_requests','SELECT,INSERT,UPDATE,DELETE') AS req_dml,
  has_schema_privilege($1,'public','CREATE') AS can_create,
  has_table_privilege($1,'shipments','SELECT,INSERT,UPDATE,DELETE') AS ship_dml`, [APP_ROLE])).rows[0]
console.log('صلاحيات دور التطبيق:', JSON.stringify(priv))
await db.end()
