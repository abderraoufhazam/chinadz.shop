import crypto from 'node:crypto'
import { db } from '../server/db.js'

const url = process.env.SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_KEY
if (!url || !key) {
  console.log('missing SUPABASE_URL / SUPABASE_SERVICE_KEY')
  process.exit(1)
}

async function upload(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) return dataUrl
  const m = dataUrl.match(/^data:(image\/(png|jpeg|jpg|webp|gif));base64,(.+)$/)
  if (!m) return dataUrl
  const buf = Buffer.from(m[3], 'base64')
  const ext = m[2] === 'jpeg' ? 'jpg' : m[2]
  const name = `${crypto.randomUUID()}.${ext}`
  const r = await fetch(`${url}/storage/v1/object/photos/${name}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': m[1] },
    body: buf
  })
  if (r.ok) return `${url}/storage/v1/object/public/photos/${name}`
  throw new Error('upload failed: ' + r.status)
}

let moved = 0

for (const row of await db.prepare('SELECT id, logo FROM offices WHERE logo IS NOT NULL').all()) {
  if (row.logo && row.logo.startsWith('data:')) {
    const u = await upload(row.logo)
    await db.prepare('UPDATE offices SET logo=? WHERE id=?').run(u, row.id)
    moved++
  }
}

for (const row of await db.prepare('SELECT id, passport_photo FROM travelers WHERE passport_photo IS NOT NULL').all()) {
  if (row.passport_photo && row.passport_photo.startsWith('data:')) {
    const u = await upload(row.passport_photo)
    await db.prepare('UPDATE travelers SET passport_photo=? WHERE id=?').run(u, row.id)
    moved++
  }
}

for (const row of await db.prepare('SELECT id, photos, traveler_passport_photo FROM shipments').all()) {
  let photos = []
  try { photos = JSON.parse(row.photos || '[]') } catch {}
  if (Array.isArray(photos)) {
    let changed = false
    const next = []
    for (const p of photos) {
      if (typeof p === 'string' && p.startsWith('data:')) { next.push(await upload(p)); changed = true; moved++ }
      else next.push(p)
    }
    if (changed) await db.prepare('UPDATE shipments SET photos=? WHERE id=?').run(JSON.stringify(next), row.id)
  }
  if (row.traveler_passport_photo && row.traveler_passport_photo.startsWith('data:')) {
    const u = await upload(row.traveler_passport_photo)
    await db.prepare('UPDATE shipments SET traveler_passport_photo=? WHERE id=?').run(u, row.id)
    moved++
  }
}

for (const table of ['tracking_stages', 'allocation_stages']) {
  for (const row of await db.prepare(`SELECT id, photo FROM ${table} WHERE photo IS NOT NULL`).all()) {
    if (row.photo && row.photo.startsWith('data:')) {
      const u = await upload(row.photo)
      await db.prepare(`UPDATE ${table} SET photo=? WHERE id=?`).run(u, row.id)
      moved++
    }
  }
}

for (const row of await db.prepare('SELECT id, auto_entrepreneur_card FROM users WHERE auto_entrepreneur_card IS NOT NULL').all()) {
  if (row.auto_entrepreneur_card && row.auto_entrepreneur_card.startsWith('data:')) {
    const u = await upload(row.auto_entrepreneur_card)
    await db.prepare('UPDATE users SET auto_entrepreneur_card=? WHERE id=?').run(u, row.id)
    moved++
  }
}

console.log('moved photos:', moved)
process.exit(0)
