// أدوات مشتركة للنسخ الاحتياطي: التشفير AES-256-GCM + ضغط gzip + إدارة المفتاح
import crypto from 'node:crypto'
import zlib from 'node:zlib'
import fs from 'node:fs'

const DEFAULT_KEY_FILE = 'C:/Users/user/Documents/deepseek-harness/default-workspace/.chinadz-secrets/backup.key'
export const DEFAULT_ENV_FILE = 'C:/Users/user/Documents/deepseek-harness/default-workspace/.chinadz-secrets/backup.env'

// تحميل متغيرات البيئة من ملف خارجي (لا يُرفع إلى GitHub)
export function loadEnv(file) {
  const f = process.env.CHINADZ_ENV_FILE || file || DEFAULT_ENV_FILE
  if (!fs.existsSync(f)) return
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/)
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].trim()
  }
}

// جلب مفتاح التشفير (32 بايت) من متغير بيئة أو ملف مفتاح خارجي
export function getKey() {
  if (process.env.BACKUP_KEY) {
    const k = Buffer.from(process.env.BACKUP_KEY, 'hex')
    if (k.length === 32) return k
  }
  const file = process.env.BACKUP_KEY_FILE || DEFAULT_KEY_FILE
  if (fs.existsSync(file)) {
    const raw = fs.readFileSync(file, 'utf8').trim()
    const k = Buffer.from(raw, 'hex')
    if (k.length === 32) return k
    if (raw.length === 32) return Buffer.from(raw, 'utf8')
  }
  throw new Error('مفتاح التشفير مفقود — اضبط BACKUP_KEY أو BACKUP_KEY_FILE')
}

// تشفير AES-256-GCM
export function encrypt(plainBuf) {
  const key = getKey()
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const ct = Buffer.concat([cipher.update(plainBuf), cipher.final()])
  const tag = cipher.getAuthTag()
  return Buffer.concat([iv, tag, ct]) // [12 iv][16 tag][ciphertext]
}

// فك التشفير
export function decrypt(payloadBuf) {
  const key = getKey()
  const iv = payloadBuf.subarray(0, 12)
  const tag = payloadBuf.subarray(12, 28)
  const ct = payloadBuf.subarray(28)
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(ct), decipher.final()])
}

export const gzip = (buf) => zlib.gzipSync(buf)
export const gunzip = (buf) => zlib.gunzipSync(buf)
export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex')
