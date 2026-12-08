import { db, initDb } from './db.js'
import { uid, makeCode, hashPassword, STAGE_ORDER } from './util.js'

async function main() {
  await initDb()
  const exists = (await db.prepare("SELECT COUNT(*)::int AS c FROM users WHERE role IN ('manager','staff')").get()).c
  if (exists > 0) {
    console.log('Seed already done — skipping.')
    return
  }

  const adminHash = await hashPassword('admin123')
  await db.prepare('INSERT INTO users (id, role, name, phone, password_hash) VALUES (?,?,?,?,?)')
    .run(uid(), 'admin', 'إدارة المنصة', 'admin', adminHash)

  const officeId = uid()
  await db.prepare('INSERT INTO offices (id, name, city_china, city_algeria, phone, status) VALUES (?,?,?,?,?,?)')
    .run(officeId, 'مكتب الطريق السريع', 'قوانغتشو', 'الجزائر العاصمة', '0550000001', 'active')

  const managerHash = await hashPassword('manager123')
  await db.prepare('INSERT INTO users (id, role, office_id, branch, name, phone, password_hash) VALUES (?,?,?,?,?,?,?)')
    .run(uid(), 'manager', officeId, 'all', 'أحمد المدير', '0550000002', managerHash)

  const staffHash = await hashPassword('staff123')
  await db.prepare('INSERT INTO users (id, role, office_id, branch, name, phone, password_hash) VALUES (?,?,?,?,?,?,?)')
    .run(uid(), 'staff', officeId, 'china', 'موظف الصين', '0550000003', staffHash)
  await db.prepare('INSERT INTO users (id, role, office_id, branch, name, phone, password_hash) VALUES (?,?,?,?,?,?,?)')
    .run(uid(), 'staff', officeId, 'algeria', 'موظف الجزائر', '0550000004', staffHash)

  const travelerHash = await hashPassword('traveler123')
  await db.prepare('INSERT INTO users (id, role, name, phone, email, password_hash, member_code) VALUES (?,?,?,?,?,?,?)')
    .run(uid(), 'traveler', 'مسافر تجريبي', '0550000005', 'traveler@demo.com', travelerHash, makeCode('TRV'))

  const shipId = uid()
  await db.prepare(
    `INSERT INTO shipments (id, code, office_id, client_name, client_phone, description, city_china, city_algeria, client_mode, client_rate, weight_kg, client_total, client_total_final, status)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  ).run(shipId, makeCode(), officeId, 'سارة', '0550000006', 'ملابس أطفال', 'قوانغتشو', 'الجزائر العاصمة', 'per_kg', 5000, 10, 50000, 50000, 'received_china')

  for (const stage of STAGE_ORDER) {
    const isFirst = stage === 'china_office'
    await db.prepare('INSERT INTO tracking_stages (shipment_id, stage, status, done_at) VALUES (?,?,?,?) ON CONFLICT (shipment_id, stage) DO NOTHING')
      .run(shipId, stage, isFirst ? 'done' : 'pending', isFirst ? new Date().toISOString() : null)
  }

  console.log('Seed complete.')
  console.log('  admin          : admin / admin123')
  console.log('  manager (all)  : 0550000002 / manager123')
  console.log('  china office   : 0550000003 / staff123')
  console.log('  algeria office : 0550000004 / staff123')
  console.log('  traveler       : 0550000005 / traveler123')
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1) })
