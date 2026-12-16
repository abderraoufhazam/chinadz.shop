// التحقق من سلامة محتوى ملفات Storage داخل النسخة مقابل المصدر الحي (مقارنة SHA-256)
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { decrypt, gunzip, loadEnv } from './backup-util.mjs'

loadEnv()
const BACKUP_DIR = process.env.BACKUP_DIR || 'C:/Users/user/Documents/deepseek-harness/default-workspace/chinadz-backups'
const SUPABASE_URL = process.env.SUPABASE_URL
const SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY

const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex')

async function downloadLive(bucket, name) {
  const r = await fetch(`${SUPABASE_URL}/storage/v1/object/${bucket}/${name}`, { headers: { Authorization: `Bearer ${SERVICE_KEY}` } })
  if (!r.ok) return null
  return Buffer.from(await r.arrayBuffer())
}

async function main() {
  const metas = fs.readdirSync(BACKUP_DIR).filter(f => f.endsWith('.meta.json')).sort().reverse()
  const m = JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, metas[0]), 'utf8'))
  const enc = fs.readFileSync(path.join(BACKUP_DIR, m.file))
  const bundle = JSON.parse(gunzip(decrypt(enc)).toString('utf8'))

  let total = 0, matched = 0, missing = 0, mismatch = 0
  console.log('=== التحقق من سلامة محتوى ملفات Storage (SHA-256) ===')
  for (const [bk, info] of Object.entries(bundle.storage)) {
    const files = info.files || []
    console.log(`\n${bk} (${info.public ? 'عام' : 'خاص'}): ${files.length} ملفًا`)
    for (const f of files) {
      total++
      const backupHash = sha256(Buffer.from(f.bytes, 'base64'))
      const live = await downloadLive(bk, f.path)
      if (!live) { missing++; console.log(`   ❌ ${f.path}: الملف غير موجود في المصدر الحي`); continue }
      const liveHash = sha256(live)
      if (backupHash === liveHash) { matched++; console.log(`   ✅ ${f.path} (${(live.length / 1024).toFixed(1)} ك.ب) متطابق`) }
      else { mismatch++; console.log(`   ❌ ${f.path}: SHA-256 غير متطابق`) }
    }
  }
  console.log(`\n=== النتيجة: ${matched}/${total} متطابق | مفقود: ${missing} | غير متطابق: ${mismatch} ===`)
  process.exit(matched === total && missing === 0 && mismatch === 0 ? 0 : 1)
}
main().catch(e => { console.error('❌', e.message); process.exit(1) })
