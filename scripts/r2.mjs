// رفع النسخ إلى Cloudflare R2 (واجهة S3) — توقيع SigV4 يدوي دون مكتبات خارجية
import crypto from 'node:crypto'

const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest()
const sha256hex = (d) => crypto.createHash('sha256').update(d).digest('hex')

function amzTimestamp(d) {
  return d.toISOString().replace(/[:-]|\.\d{3}/g, '')
}

function encodeKey(key) {
  // تشفير أجزاء المسار مع إبقاء الفواصل
  return key.split('/').map(encodeURIComponent).join('/')
}

// طلب S3 عام (PUT/GET/DELETE) بتوقيع AWS SigV4
async function s3Request({ method, endpoint, bucket, key, query = {}, body }, creds) {
  const { R2_ACCESS_KEY_ID: ak, R2_SECRET_ACCESS_KEY: sk, R2_REGION = 'auto' } = creds
  const u = new URL(endpoint)
  const host = u.host
  const now = new Date()
  const amzDate = amzTimestamp(now)
  const date = amzDate.slice(0, 8)
  const scope = `${date}/${R2_REGION}/s3/aws4_request`

  const payloadHash = sha256hex(body || Buffer.alloc(0))
  const canonicalUri = `/${bucket}/${encodeKey(key)}`
  const qp = Object.keys(query).sort().map(k => `${encodeURIComponent(k)}=${encodeURIComponent(query[k])}`).join('&')
  const canonicalQuery = qp
  const canonicalHeaders = `host:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date'
  const canonicalRequest = [method, canonicalUri, canonicalQuery, canonicalHeaders, signedHeaders, payloadHash].join('\n')
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256hex(canonicalRequest)].join('\n')

  const kDate = hmac('AWS4' + sk, date)
  const kRegion = hmac(kDate, R2_REGION)
  const kService = hmac(kRegion, 's3')
  const kSigning = hmac(kService, 'aws4_request')
  const signature = hmac(kSigning, stringToSign).toString('hex')
  const auth = `AWS4-HMAC-SHA256 Credential=${ak}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`

  const url = `${endpoint.replace(/\/$/, '')}/${bucket}/${encodeKey(key)}${qp ? '?' + qp : ''}`
  const r = await fetch(url, {
    method,
    headers: {
      Authorization: auth,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      'Content-Type': 'application/octet-stream'
    },
    body: body || undefined
  })
  return r
}

// رفع كائن إلى R2
export async function uploadToR2({ endpoint, bucket, key, body }, creds) {
  const r = await s3Request({ method: 'PUT', endpoint, bucket, key, body }, creds)
  if (!r.ok) {
    const t = await r.text().catch(() => '')
    throw new Error(`R2 PUT ${r.status}: ${t.slice(0, 120)}`)
  }
  return true
}

// سرد المفاتيح (list-type=2 مع prefix)
export async function listR2({ endpoint, bucket, prefix = '' }, creds) {
  const keys = []
  let token = null
  while (true) {
    const query = { 'list-type': '2', prefix }
    if (token) query['continuation-token'] = token
    const r = await s3Request({ method: 'GET', endpoint, bucket, key: '', query }, creds)
    if (!r.ok) throw new Error(`R2 list ${r.status}`)
    const txt = await r.text()
    // تحليل XML مبسّط
    const keyMatches = [...txt.matchAll(/<Key>([^<]+)<\/Key>/g)].map(m => m[1])
    keys.push(...keyMatches)
    const truncated = /<IsTruncated>true<\/IsTruncated>/.test(txt)
    const tok = txt.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/)
    if (!truncated || !tok) break
    token = tok[1]
  }
  return keys
}

// حذف كائن من R2
export async function deleteR2({ endpoint, bucket, key }, creds) {
  const r = await s3Request({ method: 'DELETE', endpoint, bucket, key }, creds)
  return r.ok
}

// سياسة الاحتفاظ على R2: 30 يومية + 12 أسبوعية + 12 شهرية
export async function r2Retention({ endpoint, bucket }, creds) {
  const all = await listR2({ endpoint, bucket }, creds)
  const byType = { daily: [], weekly: [], monthly: [] }
  for (const k of all) {
    for (const t of ['daily', 'weekly', 'monthly']) if (k.includes('-' + t)) { byType[t].push(k) }
  }
  const keep = { daily: 30, weekly: 12, monthly: 12 }
  let removed = 0
  for (const t of ['daily', 'weekly', 'monthly']) {
    const sorted = byType[t].sort().reverse() // الأحدث أولًا (الأسماء تحمل طابعًا زمنيًا)
    for (const k of sorted.slice(keep[t])) {
      if (await deleteR2({ endpoint, bucket, key: k }, creds)) removed++
    }
  }
  return removed
}
