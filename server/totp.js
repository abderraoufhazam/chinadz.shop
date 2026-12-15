import crypto from 'node:crypto'

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

function base32Decode(str) {
  const s = String(str || '').toUpperCase().replace(/[^A-Z2-7]/g, '')
  let bits = 0, value = 0
  const chunks = []
  for (const c of s) {
    value = (value << 5) | ALPHABET.indexOf(c)
    bits += 5
    if (bits >= 8) { bits -= 8; chunks.push((value >>> bits) & 0xff) }
  }
  return Buffer.from(chunks)
}

function totpAt(secret, counter) {
  const key = base32Decode(secret)
  const buf = Buffer.alloc(8)
  buf.writeBigUInt64BE(BigInt(counter))
  const h = crypto.createHmac('sha1', key).update(buf).digest()
  const o = h[h.length - 1] & 0x0f
  return (((h.readUInt32BE(o) & 0x7fffffff) % 1000000).toString()).padStart(6, '0')
}

// التحقق من رمز TOTP (يتغيّر كل 30 ثانية) — تسامح ±1 نافذة زمنية
export function verifyTotp(secret, code, tolerance = 1) {
  if (!secret || !code) return false
  const c = Math.floor(Date.now() / 1000 / 30)
  for (let w = -tolerance; w <= tolerance; w++) {
    if (totpAt(secret, c + w) === String(code).trim()) return true
  }
  return false
}

export function generateTotpSecret() {
  const b = crypto.randomBytes(20)
  let bits = 0, value = 0, out = ''
  for (const byte of b) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) { bits -= 5; out += ALPHABET[(value >>> bits) & 31] }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31]
  return out
}
