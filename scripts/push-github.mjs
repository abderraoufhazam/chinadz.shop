import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..')

const tokenFile = path.join(root, '.github-token')
const TOKEN = process.env.GITHUB_TOKEN || (fs.existsSync(tokenFile) ? fs.readFileSync(tokenFile, 'utf8').trim() : '')
const USER = process.env.GITHUB_USER
const REPO = process.env.REPO_NAME
const PRIVATE = process.env.REPO_PRIVATE !== 'false'

if (!TOKEN || !USER || !REPO) {
  console.error('مطلوب: GITHUB_TOKEN و GITHUB_USER و REPO_NAME')
  process.exit(1)
}

const EXCLUDE = new Set(['node_modules', 'client/dist', 'public', 'data', '.npm-cache', '.git', '.github-token', 'cloudflared.exe', '.vercel', '.vercel-global', '.env.local', '.env', 'node_modules/.bin'])

function collect(dir, base) {
  const out = []
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name)
    const rel = path.relative(base, full).split(path.sep).join('/')
    if (EXCLUDE.has(rel)) continue
    const st = fs.statSync(full)
    if (st.isDirectory()) out.push(...collect(full, base))
    else if (st.isFile()) out.push(rel)
  }
  return out
}

async function gh(path_, opts = {}) {
  const res = await fetch(`https://api.github.com${path_}`, {
    ...opts,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'chinadz-push',
      ...(opts.headers || {})
    }
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`${path_} -> ${res.status} ${JSON.stringify(json).slice(0, 300)}`)
  return json
}

async function main() {
  // 1) إنشاء المستودع (تجاهل إن كان موجودًا)
  try {
    await gh('/user/repos', { method: 'POST', body: JSON.stringify({ name: REPO, private: PRIVATE, auto_init: true }) })
    console.log(`تم إنشاء المستودع ${REPO} (${PRIVATE ? 'خاص' : 'عام'})`)
  } catch (e) {
    console.log('المستودع موجود مسبقًا أو تعذّر إنشاؤه:', e.message)
  }

  // 1.5) تهيئة المستودع الفارغ إن لزم
  try {
    await gh(`/repos/${USER}/${REPO}/git/refs/heads/main`)
  } catch {
    const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8')
    await gh(`/repos/${USER}/${REPO}/contents/README.md`, {
      method: 'PUT',
      body: JSON.stringify({ message: 'تهيئة المستودع', content: Buffer.from(readme).toString('base64') })
    })
    console.log('تمت تهيئة المستودع الفارغ')
  }

  // 2) جمع الملفات
  const files = collect(root, root)
  console.log(`سيتم رفع ${files.length} ملفًا`)

  // 3) إنشاء blobs
  const tree = []
  for (const rel of files) {
    const content = fs.readFileSync(path.join(root, rel))
    const b64 = content.toString('base64')
    const blob = await gh(`/repos/${USER}/${REPO}/git/blobs`, { method: 'POST', body: JSON.stringify({ content: b64, encoding: 'base64' }) })
    tree.push({ path: rel, mode: '100644', type: 'blob', sha: blob.sha })
  }

  // 4) إنشاء الشجرة
  const treeRes = await gh(`/repos/${USER}/${REPO}/git/trees`, { method: 'POST', body: JSON.stringify({ tree }) })

  // 5) جلب الـ commit الحالي
  const parentSha = (await gh(`/repos/${USER}/${REPO}/git/refs/heads/main`)).object.sha

  // 6) إنشاء commit
  const commit = await gh(`/repos/${USER}/${REPO}/git/commits`, {
    method: 'POST',
    body: JSON.stringify({ message: process.env.COMMIT_MESSAGE || 'إضافة تطبيق ChinaDz', tree: treeRes.sha, parents: [parentSha] })
  })

  // 7) تحديث ref
  await gh(`/repos/${USER}/${REPO}/git/refs/heads/main`, { method: 'PATCH', body: JSON.stringify({ sha: commit.sha, force: true }) })

  console.log('تم الرفع بنجاح ✅')
  console.log(`الرابط: https://github.com/${USER}/${REPO}`)
}

main().catch((e) => { console.error('فشل الرفع:', e.message); process.exit(1) })
