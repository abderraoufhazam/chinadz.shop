const base = 'https://chinadzshop.vercel.app'
async function req(url, method, body) {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  const t = await r.text()
  return { status: r.status, ct: r.headers.get('content-type'), body: t.slice(0, 120) }
}
console.log('GET /api/auth/me ->', JSON.stringify(await req('/api/auth/me', 'GET')))
console.log('POST /api/auth/login ->', JSON.stringify(await req('/api/auth/login', 'POST', { phone: 'mepirf' })))
console.log('GET /api/auth ->', JSON.stringify(await req('/api/auth', 'GET')))
process.exit(0)
