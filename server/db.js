import pg from 'pg'

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL || process.env.POSTGRES_URL,
  ssl: { rejectUnauthorized: false },
  max: 1,
  idleTimeoutMillis: 20000,
  connectionTimeoutMillis: 10000
})

// تحويل ? إلى $1,$2,... و datetime('now') إلى now()
function pgSql(sql) {
  let i = 0
  return sql.replace(/\?/g, () => `$${++i}`).replace(/datetime\('now'\)/g, 'now()')
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    role TEXT NOT NULL,
    office_id TEXT,
    branch TEXT,
    name TEXT NOT NULL,
    phone TEXT,
    email TEXT,
    member_code TEXT,
    username TEXT,
    status TEXT DEFAULT 'active',
    password_hash TEXT NOT NULL,
    auto_entrepreneur_card TEXT,
    passport TEXT,
    verified INTEGER DEFAULT 0,
    rating DOUBLE PRECISION DEFAULT 0,
    rating_count INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS offices (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    subdomain TEXT,
    city_china TEXT,
    city_algeria TEXT,
    address_china TEXT,
    address_algeria TEXT,
    phone TEXT,
    algeria_phone TEXT,
    rating DOUBLE PRECISION DEFAULT 0,
    rating_count INTEGER DEFAULT 0,
    subscription_code TEXT,
    logo TEXT,
    brand_primary TEXT,
    brand_secondary TEXT,
    brand_cover TEXT,
    brand_whatsapp TEXT,
    brand_address TEXT,
    brand_welcome TEXT,
    brand_show_contact BOOLEAN DEFAULT false,
    status TEXT DEFAULT 'pending',
    created_at TIMESTAMPTZ DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS shipments (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    office_id TEXT NOT NULL,
    client_id TEXT,
    client_code TEXT,
    client_name TEXT,
    client_phone TEXT,
    description TEXT,
    city_china TEXT,
    city_algeria TEXT,
    client_mode TEXT,
    client_rate DOUBLE PRECISION,
    original_rate DOUBLE PRECISION,
    weight_kg DOUBLE PRECISION,
    pieces INTEGER,
    weight_per_piece DOUBLE PRECISION,
    client_total DOUBLE PRECISION DEFAULT 0,
    extra_fees TEXT DEFAULT '[]',
    client_total_final DOUBLE PRECISION DEFAULT 0,
    damaged_pieces INTEGER DEFAULT 0,
    damage_total DOUBLE PRECISION DEFAULT 0,
    traveler_name TEXT,
    traveler_phone TEXT,
    traveler_mode TEXT,
    traveler_rate DOUBLE PRECISION,
    traveler_total DOUBLE PRECISION DEFAULT 0,
    paid_traveler INTEGER DEFAULT 0,
    paid_client INTEGER DEFAULT 0,
    traveler_code TEXT,
    traveler_phone_china TEXT,
    traveler_phone_algeria TEXT,
    traveler_passport TEXT,
    traveler_passport_photo TEXT,
    traveler_wilaya TEXT,
    traveler_commune TEXT,
    traveler_neighborhood TEXT,
    traveler_departure_date TEXT,
    traveler_user_id TEXT,
    algeria_office_user_id TEXT,
    published INTEGER DEFAULT 0,
    status TEXT DEFAULT 'received_china',
    photos TEXT DEFAULT '[]',
    signature TEXT,
    expected_arrival TEXT,
    created_by TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS payments (
    id TEXT PRIMARY KEY,
    office_id TEXT NOT NULL,
    shipment_id TEXT,
    part_id TEXT,
    kind TEXT,
    direction TEXT,
    amount DOUBLE PRECISION DEFAULT 0,
    party_id TEXT,
    party_name TEXT,
    method TEXT DEFAULT 'cash',
    status TEXT DEFAULT 'paid',
    note TEXT,
    recorded_by TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS rate_limits (
    key TEXT PRIMARY KEY,
    count INTEGER DEFAULT 1,
    first_at TIMESTAMPTZ DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS audit_log (
    id SERIAL PRIMARY KEY,
    user_id TEXT,
    office_id TEXT,
    action TEXT,
    entity TEXT,
    entity_id TEXT,
    details TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS tracking_stages (
    id SERIAL PRIMARY KEY,
    shipment_id TEXT NOT NULL,
    stage TEXT NOT NULL,
    status TEXT DEFAULT 'pending',
    photo TEXT,
    airport_difficulty TEXT,
    done_at TIMESTAMPTZ,
    UNIQUE(shipment_id, stage)
  )`,
  `CREATE TABLE IF NOT EXISTS clients (
    id TEXT PRIMARY KEY,
    office_id TEXT NOT NULL,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    phone TEXT,
    national_id TEXT,
    wilaya TEXT,
    commune TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE(office_id, code)
  )`,
  `CREATE TABLE IF NOT EXISTS travelers (
    id TEXT PRIMARY KEY,
    office_id TEXT NOT NULL,
    name TEXT NOT NULL,
    phone_china TEXT,
    phone_algeria TEXT,
    passport TEXT,
    passport_photo TEXT,
    wilaya TEXT,
    commune TEXT,
    neighborhood TEXT,
    traveler_user_id TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS allocations (
    id TEXT PRIMARY KEY,
    code TEXT,
    shipment_id TEXT NOT NULL,
    office_id TEXT NOT NULL,
    traveler_id TEXT,
    traveler_user_id TEXT,
    traveler_name TEXT,
    traveler_phone_china TEXT,
    traveler_phone_algeria TEXT,
    traveler_passport TEXT,
    traveler_wilaya TEXT,
    traveler_commune TEXT,
    traveler_neighborhood TEXT,
    pieces DOUBLE PRECISION DEFAULT 0,
    weight_per_piece DOUBLE PRECISION DEFAULT 0,
    weight_kg DOUBLE PRECISION DEFAULT 0,
    mode TEXT DEFAULT 'per_piece',
    rate DOUBLE PRECISION DEFAULT 0,
    total DOUBLE PRECISION DEFAULT 0,
    status TEXT DEFAULT 'assigned',
    traveler_code TEXT,
    algeria_office_user_id TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_alloc_shipment ON allocations(shipment_id)`,
  `CREATE INDEX IF NOT EXISTS idx_alloc_traveler ON allocations(traveler_user_id)`,
  `CREATE TABLE IF NOT EXISTS allocation_stages (
    id SERIAL PRIMARY KEY,
    allocation_id TEXT NOT NULL,
    stage TEXT NOT NULL,
    status TEXT DEFAULT 'pending',
    photo TEXT,
    airport_difficulty TEXT,
    done_at TIMESTAMPTZ,
    UNIQUE(allocation_id, stage)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_alloc_stages ON allocation_stages(allocation_id)`,
  `CREATE INDEX IF NOT EXISTS idx_shipments_office ON shipments(office_id)`,
  `CREATE INDEX IF NOT EXISTS idx_payments_office ON payments(office_id)`,
  `CREATE TABLE IF NOT EXISTS subscriptions (
    id TEXT PRIMARY KEY,
    office_id TEXT NOT NULL,
    plan_months INTEGER NOT NULL,
    plan_label TEXT,
    price DOUBLE PRECISION DEFAULT 0,
    payment_method TEXT,
    amount_paid DOUBLE PRECISION DEFAULT 0,
    currency TEXT DEFAULT 'DZD',
    reference TEXT,
    paid_at TIMESTAMPTZ,
    start_date TIMESTAMPTZ,
    end_date TIMESTAMPTZ,
    status TEXT DEFAULT 'active',
    confirmed_by TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_subscriptions_office ON subscriptions(office_id)`,
  `CREATE INDEX IF NOT EXISTS idx_subscriptions_end ON subscriptions(end_date)`,
  `CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    office_id TEXT NOT NULL,
    type TEXT,
    title TEXT,
    body TEXT,
    subscription_id TEXT,
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_office ON notifications(office_id)`,
  `CREATE TABLE IF NOT EXISTS app_settings (
    id INTEGER PRIMARY KEY DEFAULT 1,
    phone TEXT,
    whatsapp TEXT,
    email TEXT,
    price_3m DOUBLE PRECISION DEFAULT 0,
    price_6m DOUBLE PRECISION DEFAULT 0,
    price_12m DOUBLE PRECISION DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS notification_reads (
    id TEXT PRIMARY KEY,
    notification_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    read_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE(notification_id, user_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_notification_reads_user ON notification_reads(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_shipments_office_created ON shipments(office_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_shipments_office_status ON shipments(office_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_clients_office_name ON clients(office_id, name)`,
  `CREATE INDEX IF NOT EXISTS idx_travelers_office_name ON travelers(office_id, name)`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_office_created ON notifications(office_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS warehouses (
    id TEXT PRIMARY KEY,
    office_id TEXT NOT NULL UNIQUE,
    name TEXT DEFAULT 'المخزن الرئيسي',
    description TEXT,
    alert_days INTEGER DEFAULT 30,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_warehouses_office ON warehouses(office_id)`,
  `CREATE TABLE IF NOT EXISTS warehouse_unregistered (
    id TEXT PRIMARY KEY,
    office_id TEXT NOT NULL,
    description TEXT,
    note TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_warehouse_unregistered_office ON warehouse_unregistered(office_id)`,
  `CREATE TABLE IF NOT EXISTS traveler_ratings (
    id TEXT PRIMARY KEY,
    office_id TEXT NOT NULL,
    traveler_user_id TEXT,
    shipment_id TEXT,
    stars INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
    comment TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    UNIQUE(office_id, shipment_id, traveler_user_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_traveler_ratings_user ON traveler_ratings(traveler_user_id)`,
  // ===== التوقيع الإلكتروني وإثبات الاستلام =====
  `CREATE TABLE IF NOT EXISTS evidence (
    id TEXT PRIMARY KEY,
    office_id TEXT NOT NULL,
    shipment_id TEXT NOT NULL,
    allocation_id TEXT,
    operation TEXT NOT NULL,
    signer_name TEXT NOT NULL,
    signer_role TEXT,
    signer_type TEXT NOT NULL,
    signer_phone TEXT,
    on_behalf_of TEXT,
    method TEXT NOT NULL,
    signature_key TEXT NOT NULL,
    signature_sha256 TEXT,
    employee_user_id TEXT,
    employee_name TEXT,
    employee_role TEXT,
    signature_request_id TEXT,
    signed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    voided_at TIMESTAMPTZ,
    void_reason TEXT,
    voided_by TEXT,
    voided_by_name TEXT
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_evidence_shipment_op ON evidence (shipment_id, operation) WHERE allocation_id IS NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_evidence_alloc_op ON evidence (allocation_id, operation) WHERE allocation_id IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS idx_evidence_shipment ON evidence(shipment_id)`,
  `CREATE TABLE IF NOT EXISTS signature_requests (
    id TEXT PRIMARY KEY,
    token_hash TEXT UNIQUE NOT NULL,
    office_id TEXT NOT NULL,
    shipment_id TEXT NOT NULL,
    allocation_id TEXT,
    operation TEXT NOT NULL,
    payload JSONB,
    signer_prefill_name TEXT,
    signer_type_hint TEXT,
    created_by TEXT,
    created_by_name TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    used_evidence_id TEXT,
    cancelled_at TIMESTAMPTZ,
    status TEXT NOT NULL DEFAULT 'pending'
  )`,
  `CREATE INDEX IF NOT EXISTS idx_signature_requests_shipment ON signature_requests(shipment_id, operation)`,
  `CREATE INDEX IF NOT EXISTS idx_signature_requests_pending ON signature_requests(shipment_id) WHERE used_at IS NULL AND cancelled_at IS NULL`
]

const MIGRATIONS = [
  'ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_china TEXT',
  'ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS schema_version INTEGER',
  'ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_algeria TEXT',
  'ALTER TABLE users ADD COLUMN IF NOT EXISTS wilaya TEXT',
  'ALTER TABLE users ADD COLUMN IF NOT EXISTS commune TEXT',
  'ALTER TABLE users ADD COLUMN IF NOT EXISTS neighborhood TEXT',
  'ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER DEFAULT 0',
  'ALTER TABLE offices ADD COLUMN IF NOT EXISTS wilaya TEXT',
  'ALTER TABLE offices ADD COLUMN IF NOT EXISTS commune TEXT',
  'ALTER TABLE offices ADD COLUMN IF NOT EXISTS logo TEXT',
  'ALTER TABLE shipments ADD COLUMN IF NOT EXISTS original_rate DOUBLE PRECISION',
  'ALTER TABLE shipments ADD COLUMN IF NOT EXISTS algeria_office_user_id TEXT',
  'ALTER TABLE allocations ADD COLUMN IF NOT EXISTS code TEXT',
  'ALTER TABLE allocations ADD COLUMN IF NOT EXISTS algeria_office_user_id TEXT',
  'ALTER TABLE shipments ADD COLUMN IF NOT EXISTS warehouse_section TEXT',
  'ALTER TABLE shipments ADD COLUMN IF NOT EXISTS warehouse_shelf TEXT',
  'ALTER TABLE shipments ADD COLUMN IF NOT EXISTS warehouse_floor TEXT',
  'ALTER TABLE shipments ADD COLUMN IF NOT EXISTS warehouse_slot TEXT',
  'ALTER TABLE shipments ADD COLUMN IF NOT EXISTS warehouse_in_at TIMESTAMPTZ',
  'ALTER TABLE shipments ADD COLUMN IF NOT EXISTS warehouse_out_at TIMESTAMPTZ',
  'ALTER TABLE shipments ADD COLUMN IF NOT EXISTS warehouse_out_reason TEXT',
  'ALTER TABLE shipments ADD COLUMN IF NOT EXISTS warehouse_missing BOOLEAN DEFAULT false',
  'ALTER TABLE notifications ADD COLUMN IF NOT EXISTS user_id TEXT',
  'ALTER TABLE notifications ADD COLUMN IF NOT EXISTS shipment_id TEXT',
  'ALTER TABLE offices ADD COLUMN IF NOT EXISTS brand_primary TEXT',
  'ALTER TABLE offices ADD COLUMN IF NOT EXISTS brand_secondary TEXT',
  'ALTER TABLE offices ADD COLUMN IF NOT EXISTS brand_cover TEXT',
  'ALTER TABLE offices ADD COLUMN IF NOT EXISTS brand_whatsapp TEXT',
  'ALTER TABLE offices ADD COLUMN IF NOT EXISTS brand_address TEXT',
  'ALTER TABLE offices ADD COLUMN IF NOT EXISTS brand_welcome TEXT',
  'ALTER TABLE offices ADD COLUMN IF NOT EXISTS brand_show_contact BOOLEAN DEFAULT false',
  'ALTER TABLE offices ADD COLUMN IF NOT EXISTS subdomain TEXT',
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_offices_subdomain ON offices (subdomain)',
  // ===== المراجعة الأمنية (v3): حماية الإثباتات من الحذف التتابعي + أقل صلاحية للأدوار العامة =====
  // تحويل قيود evidence ← shipments/offices/allocations من CASCADE/SET NULL إلى RESTRICT (يُعاد إنشاؤها في FKS لاحقًا)
  `DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_evidence_office' AND conrelid='evidence'::regclass AND confdeltype <> 'r') THEN ALTER TABLE evidence DROP CONSTRAINT fk_evidence_office; END IF; END $$;`,
  `DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_evidence_shipment' AND conrelid='evidence'::regclass AND confdeltype <> 'r') THEN ALTER TABLE evidence DROP CONSTRAINT fk_evidence_shipment; END IF; END $$;`,
  `DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_evidence_allocation' AND conrelid='evidence'::regclass AND confdeltype <> 'r') THEN ALTER TABLE evidence DROP CONSTRAINT fk_evidence_allocation; END IF; END $$;`,
  // إلغاء صلاحيات anon/authenticated/service_role عن جدولي الإثباتات (التطبيق يتصل بدور chinadz_app المالك؛ RLS مفعّل بلا سياسات)
  `DO $$ BEGIN
     IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN REVOKE ALL ON TABLE evidence, signature_requests FROM anon; END IF;
     IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN REVOKE ALL ON TABLE evidence, signature_requests FROM authenticated; END IF;
     IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN REVOKE ALL ON TABLE evidence, signature_requests FROM service_role; END IF;
     REVOKE ALL ON TABLE evidence, signature_requests FROM PUBLIC;
   END $$;`
]

// ===== المفاتيح الخارجية (سلامة مرجعية) — تُضاف بشكل idempotent =====
const FKS = [
  ['fk_users_office', 'users', 'office_id', 'offices', 'id', 'SET NULL'],
  ['fk_shipments_office', 'shipments', 'office_id', 'offices', 'id', 'CASCADE'],
  ['fk_shipments_client', 'shipments', 'client_id', 'clients', 'id', 'SET NULL'],
  ['fk_shipments_traveler_user', 'shipments', 'traveler_user_id', 'users', 'id', 'SET NULL'],
  ['fk_shipments_algeria_user', 'shipments', 'algeria_office_user_id', 'users', 'id', 'SET NULL'],
  ['fk_allocations_shipment', 'allocations', 'shipment_id', 'shipments', 'id', 'CASCADE'],
  ['fk_allocations_office', 'allocations', 'office_id', 'offices', 'id', 'CASCADE'],
  ['fk_allocations_traveler', 'allocations', 'traveler_id', 'travelers', 'id', 'SET NULL'],
  ['fk_allocations_traveler_user', 'allocations', 'traveler_user_id', 'users', 'id', 'SET NULL'],
  ['fk_allocations_algeria_user', 'allocations', 'algeria_office_user_id', 'users', 'id', 'SET NULL'],
  ['fk_allocation_stages_allocation', 'allocation_stages', 'allocation_id', 'allocations', 'id', 'CASCADE'],
  ['fk_tracking_stages_shipment', 'tracking_stages', 'shipment_id', 'shipments', 'id', 'CASCADE'],
  ['fk_clients_office', 'clients', 'office_id', 'offices', 'id', 'CASCADE'],
  ['fk_travelers_office', 'travelers', 'office_id', 'offices', 'id', 'CASCADE'],
  ['fk_travelers_user', 'travelers', 'traveler_user_id', 'users', 'id', 'SET NULL'],
  ['fk_payments_office', 'payments', 'office_id', 'offices', 'id', 'CASCADE'],
  ['fk_payments_shipment', 'payments', 'shipment_id', 'shipments', 'id', 'SET NULL'],
  ['fk_subscriptions_office', 'subscriptions', 'office_id', 'offices', 'id', 'CASCADE'],
  ['fk_subscriptions_confirmed_by', 'subscriptions', 'confirmed_by', 'users', 'id', 'SET NULL'],
  ['fk_notifications_office', 'notifications', 'office_id', 'offices', 'id', 'CASCADE'],
  ['fk_notifications_subscription', 'notifications', 'subscription_id', 'subscriptions', 'id', 'SET NULL'],
  ['fk_notification_reads_notification', 'notification_reads', 'notification_id', 'notifications', 'id', 'CASCADE'],
  ['fk_notification_reads_user', 'notification_reads', 'user_id', 'users', 'id', 'CASCADE'],
  ['fk_warehouses_office', 'warehouses', 'office_id', 'offices', 'id', 'CASCADE'],
  ['fk_warehouse_unregistered_office', 'warehouse_unregistered', 'office_id', 'offices', 'id', 'CASCADE'],
  ['fk_traveler_ratings_office', 'traveler_ratings', 'office_id', 'offices', 'id', 'CASCADE'],
  ['fk_traveler_ratings_user', 'traveler_ratings', 'traveler_user_id', 'users', 'id', 'SET NULL'],
  ['fk_traveler_ratings_shipment', 'traveler_ratings', 'shipment_id', 'shipments', 'id', 'SET NULL'],
  ['fk_evidence_office', 'evidence', 'office_id', 'offices', 'id', 'RESTRICT'],
  ['fk_evidence_shipment', 'evidence', 'shipment_id', 'shipments', 'id', 'RESTRICT'],
  ['fk_evidence_allocation', 'evidence', 'allocation_id', 'allocations', 'id', 'RESTRICT'],
  ['fk_evidence_employee', 'evidence', 'employee_user_id', 'users', 'id', 'SET NULL'],
  ['fk_evidence_voided_by', 'evidence', 'voided_by', 'users', 'id', 'SET NULL'],
  ['fk_sigreq_office', 'signature_requests', 'office_id', 'offices', 'id', 'CASCADE'],
  ['fk_sigreq_shipment', 'signature_requests', 'shipment_id', 'shipments', 'id', 'CASCADE'],
  ['fk_sigreq_allocation', 'signature_requests', 'allocation_id', 'allocations', 'id', 'SET NULL'],
  ['fk_sigreq_creator', 'signature_requests', 'created_by', 'users', 'id', 'SET NULL']
].map(([name, table, col, refTable, refCol, onDelete]) =>
  `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='${name}') THEN ALTER TABLE ${table} ADD CONSTRAINT ${name} FOREIGN KEY (${col}) REFERENCES ${refTable}(${refCol}) ON DELETE ${onDelete}; END IF; END $$;`
)

let schemaReady = false
let initPromise = null
// إصدار مخطط قاعدة البيانات — ارفعه عند إضافة/تغيير جداول أو أعمدة أو فهارس أو قيود ليعاد تشغيل الترحيل تلقائيًا
const SCHEMA_VERSION = 3
async function runInit() {
  // مسار سريع: إن كان الإصدار الحالي مُسجَّلًا (ومعظم البدء البارد على Vercel) نتجاوز إعادة تشغيل DDL لتسريع الاستجابة
  try {
    const r = await pool.query('SELECT schema_version FROM app_settings WHERE id=1')
    if (r.rows[0] && Number(r.rows[0].schema_version) === SCHEMA_VERSION) {
      schemaReady = true
      return
    }
  } catch {}
  for (const stmt of SCHEMA) await pool.query(stmt)
  for (const stmt of MIGRATIONS) await pool.query(stmt)
  for (const stmt of FKS) await pool.query(stmt)
  try {
    await pool.query(
      'INSERT INTO app_settings (id, schema_version) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET schema_version = EXCLUDED.schema_version',
      [SCHEMA_VERSION]
    )
  } catch {}
  schemaReady = true
}
export async function initDb() {
  if (schemaReady) return
  // توحيد التهيئة: طلبات البدء البارد المتزامنة تنتظر نفس عملية الترحيل بدل تشغيل DDL عدة مرات
  if (!initPromise) initPromise = runInit().finally(() => { initPromise = null })
  return initPromise
}

export const db = {
  prepare(sql) {
    const q = pgSql(sql)
    return {
      async get(...params) { await initDb(); const r = await pool.query(q, params); return r.rows[0] },
      async all(...params) { await initDb(); const r = await pool.query(q, params); return r.rows },
      async run(...params) { await initDb(); const r = await pool.query(q, params); return { changes: r.rowCount } }
    }
  }
}

export async function audit(user, action, entity, entityId, details) {
  try {
    await db.prepare('INSERT INTO audit_log (user_id, office_id, action, entity, entity_id, details) VALUES (?,?,?,?,?,?)')
      .run(user?.id || null, user?.office_id || null, action, entity, entityId || null, details ? JSON.stringify(details) : null)
  } catch {}
}

// تنفيذ مجموعة عمليات داخل معاملة واحدة (BEGIN/COMMIT/ROLLBACK) — تُستخدم لربط الإثبات بعملية التسليم ذريًا
// ملاحظة: pool بحد أقصى اتصال واحد؛ لا تستدعِ db.prepare/audit داخل fn (استخدم tx.q)، ونفّذ التدقيق بعد الالتزام.
export async function withTx(fn) {
  await initDb()
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const q = (sql, params = []) => client.query(pgSql(sql), params)
    const out = await fn({ q, raw: client })
    await client.query('COMMIT')
    return out
  } catch (e) {
    try { await client.query('ROLLBACK') } catch {}
    throw e
  } finally {
    client.release()
  }
}
