import { DatabaseSync } from 'node:sqlite'
import { DB_PATH } from './util.js'

export const db = new DatabaseSync(DB_PATH)

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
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
  rating REAL DEFAULT 0,
  rating_count INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS offices (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  city_china TEXT,
  city_algeria TEXT,
  address_china TEXT,
  address_algeria TEXT,
  phone TEXT,
  algeria_phone TEXT,
  rating REAL DEFAULT 0,
  rating_count INTEGER DEFAULT 0,
  subscription_code TEXT,
  status TEXT DEFAULT 'pending',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS traveler_verifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  traveler_id TEXT NOT NULL,
  office_id TEXT NOT NULL,
  verified_at TEXT DEFAULT (datetime('now')),
  UNIQUE(traveler_id, office_id)
);

CREATE TABLE IF NOT EXISTS shipments (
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
  client_rate REAL,
  weight_kg REAL,
  pieces INTEGER,
  weight_per_piece REAL,
  client_total REAL DEFAULT 0,
  extra_fees TEXT DEFAULT '[]',
  client_total_final REAL DEFAULT 0,
  damaged_pieces INTEGER DEFAULT 0,
  damage_total REAL DEFAULT 0,
  traveler_name TEXT,
  traveler_phone TEXT,
  traveler_mode TEXT,
  traveler_rate REAL,
  traveler_total REAL DEFAULT 0,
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
  published INTEGER DEFAULT 0,
  status TEXT DEFAULT 'received_china',
  photos TEXT DEFAULT '[]',
  signature TEXT,
  expected_arrival TEXT,
  created_by TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS parts (
  id TEXT PRIMARY KEY,
  shipment_id TEXT NOT NULL,
  traveler_id TEXT,
  trip_id TEXT,
  mode TEXT,
  rate REAL,
  weight_kg REAL,
  pieces INTEGER,
  traveler_total REAL DEFAULT 0,
  client_liability REAL DEFAULT 0,
  paid INTEGER DEFAULT 0,
  status TEXT DEFAULT 'assigned',
  status_history TEXT DEFAULT '[]',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS trips (
  id TEXT PRIMARY KEY,
  traveler_id TEXT NOT NULL,
  from_city TEXT,
  to_city TEXT,
  departure_date TEXT,
  expected_arrival TEXT,
  airline TEXT,
  capacity_kg REAL,
  status TEXT DEFAULT 'upcoming',
  notes TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS client_requests (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  description TEXT,
  photo TEXT,
  quantity TEXT,
  city_china TEXT,
  city_algeria TEXT,
  status TEXT DEFAULT 'open',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  office_id TEXT NOT NULL,
  shipment_id TEXT,
  part_id TEXT,
  kind TEXT,
  direction TEXT,
  amount REAL DEFAULT 0,
  party_id TEXT,
  party_name TEXT,
  method TEXT DEFAULT 'cash',
  status TEXT DEFAULT 'paid',
  note TEXT,
  recorded_by TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS incidents (
  id TEXT PRIMARY KEY,
  office_id TEXT NOT NULL,
  shipment_id TEXT NOT NULL,
  part_id TEXT,
  type TEXT,
  description TEXT,
  affected_pieces INTEGER,
  affected_weight REAL,
  client_amount REAL DEFAULT 0,
  traveler_amount REAL DEFAULT 0,
  status TEXT DEFAULT 'open',
  resolved_at TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sender_id TEXT NOT NULL,
  receiver_id TEXT NOT NULL,
  shipment_id TEXT,
  request_id TEXT,
  body TEXT NOT NULL,
  read INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS ratings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shipment_id TEXT,
  rater_id TEXT NOT NULL,
  ratee_id TEXT,
  ratee_office_id TEXT,
  stars INTEGER,
  comment TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT,
  office_id TEXT,
  action TEXT,
  entity TEXT,
  entity_id TEXT,
  details TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tracking_stages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shipment_id TEXT NOT NULL,
  stage TEXT NOT NULL,
  status TEXT DEFAULT 'pending',
  photo TEXT,
  airport_difficulty TEXT,
  done_at TEXT,
  UNIQUE(shipment_id, stage)
);

CREATE TABLE IF NOT EXISTS clients (
  id TEXT PRIMARY KEY,
  office_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT,
  national_id TEXT,
  wilaya TEXT,
  commune TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE(office_id, code)
);

CREATE TABLE IF NOT EXISTS travelers (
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
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_shipments_office ON shipments(office_id);
CREATE INDEX IF NOT EXISTS idx_parts_shipment ON parts(shipment_id);
CREATE INDEX IF NOT EXISTS idx_parts_traveler ON parts(traveler_id);
CREATE INDEX IF NOT EXISTS idx_trips_traveler ON trips(traveler_id);
CREATE INDEX IF NOT EXISTS idx_messages_receiver ON messages(receiver_id);
CREATE INDEX IF NOT EXISTS idx_payments_office ON payments(office_id);
`)

const migrations = [
  "ALTER TABLE shipments ADD COLUMN signature TEXT",
  "ALTER TABLE offices ADD COLUMN rating REAL DEFAULT 0",
  "ALTER TABLE offices ADD COLUMN rating_count INTEGER DEFAULT 0",
  "ALTER TABLE ratings ADD COLUMN ratee_office_id TEXT",
  "ALTER TABLE parts ADD COLUMN paid INTEGER DEFAULT 0",
  "ALTER TABLE shipments ADD COLUMN traveler_name TEXT",
  "ALTER TABLE shipments ADD COLUMN traveler_phone TEXT",
  "ALTER TABLE shipments ADD COLUMN traveler_mode TEXT",
  "ALTER TABLE shipments ADD COLUMN traveler_rate REAL",
  "ALTER TABLE shipments ADD COLUMN traveler_total REAL DEFAULT 0",
  "ALTER TABLE shipments ADD COLUMN paid_traveler INTEGER DEFAULT 0",
  "ALTER TABLE shipments ADD COLUMN paid_client INTEGER DEFAULT 0",
  "ALTER TABLE shipments ADD COLUMN traveler_code TEXT",
  "ALTER TABLE shipments ADD COLUMN traveler_phone_china TEXT",
  "ALTER TABLE shipments ADD COLUMN traveler_phone_algeria TEXT",
  "ALTER TABLE shipments ADD COLUMN traveler_passport TEXT",
  "ALTER TABLE shipments ADD COLUMN traveler_passport_photo TEXT",
  "ALTER TABLE shipments ADD COLUMN traveler_wilaya TEXT",
  "ALTER TABLE shipments ADD COLUMN traveler_commune TEXT",
  "ALTER TABLE shipments ADD COLUMN traveler_neighborhood TEXT",
  "ALTER TABLE shipments ADD COLUMN traveler_departure_date TEXT",
  "ALTER TABLE shipments ADD COLUMN traveler_user_id TEXT",
  "ALTER TABLE offices ADD COLUMN subscription_code TEXT",
  "ALTER TABLE users ADD COLUMN member_code TEXT",
  "ALTER TABLE offices ADD COLUMN algeria_phone TEXT",
  "ALTER TABLE shipments ADD COLUMN client_code TEXT",
  "ALTER TABLE shipments ADD COLUMN weight_per_piece REAL",
  "ALTER TABLE users ADD COLUMN username TEXT",
  "ALTER TABLE users ADD COLUMN status TEXT DEFAULT 'active'",
  "ALTER TABLE shipments ADD COLUMN damaged_pieces INTEGER DEFAULT 0",
  "ALTER TABLE shipments ADD COLUMN damage_total REAL DEFAULT 0",
  "ALTER TABLE travelers ADD COLUMN traveler_user_id TEXT"
]
for (const m of migrations) { try { db.exec(m) } catch {} }

export function audit(user, action, entity, entityId, details) {
  try {
    db.prepare(
      'INSERT INTO audit_log (user_id, office_id, action, entity, entity_id, details) VALUES (?,?,?,?,?,?)'
    ).run(
      user?.id || null,
      user?.office_id || null,
      action,
      entity,
      entityId || null,
      details ? JSON.stringify(details) : null
    )
  } catch {}
}

export const userById = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id)
