import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DB_PATH } from './config.mjs';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  tier TEXT NOT NULL,
  member_code TEXT,
  birthday_month INTEGER,
  birthday_day INTEGER
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id TEXT NOT NULL REFERENCES members(id),
  purchase_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('paid', 'completed', 'pending', 'cancelled', 'refunded')),
  quantity INTEGER NOT NULL DEFAULT 1,
  refunded_quantity INTEGER NOT NULL DEFAULT 0,
  ordered_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS looks (
  look_id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id),
  client_save_id TEXT NOT NULL,
  asset_version TEXT NOT NULL,
  profile_id TEXT NOT NULL,
  eyes_shade_id TEXT,
  lips_shade_id TEXT,
  occasion TEXT,
  created_at TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  UNIQUE (member_id, client_save_id)
);

CREATE TABLE IF NOT EXISTS preference_events (
  event_id INTEGER PRIMARY KEY AUTOINCREMENT,
  look_id TEXT NOT NULL UNIQUE REFERENCES looks(look_id),
  member_id TEXT NOT NULL REFERENCES members(id),
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_orders_member ON orders(member_id);
CREATE INDEX IF NOT EXISTS idx_looks_member_created ON looks(member_id, created_at DESC);
`;

const MEMBERS = [
  { id: 'demo-a', name: '会员A', tier: '金卡', memberCode: 'PD-A-1200', birthdayMonth: 12, birthdayDay: 20 },
  { id: 'demo-b', name: '会员B', tier: '银卡', memberCode: 'PD-B-0615', birthdayMonth: 6, birthdayDay: 15 },
  { id: 'demo-c', name: '空柜会员', tier: '普通', memberCode: null, birthdayMonth: null, birthdayDay: null },
];

const ORDERS = [
  // 会员A：赤狐整盘 + 701 + 703 已付款/完成；702 的下单已取消，不能解锁
  { memberId: 'demo-a', purchaseKey: 'PD-DEMO-RF13', status: 'paid', orderedAt: '2026-11-02T10:12:00+08:00' },
  { memberId: 'demo-a', purchaseKey: 'PD-DEMO-LIP-701', status: 'paid', orderedAt: '2026-11-02T10:12:00+08:00' },
  { memberId: 'demo-a', purchaseKey: 'PD-DEMO-LIP-703', status: 'completed', orderedAt: '2026-11-18T15:40:00+08:00' },
  { memberId: 'demo-a', purchaseKey: 'PD-DEMO-LIP-702', status: 'cancelled', orderedAt: '2026-12-01T09:20:00+08:00' },
  // 会员B：只买 702；赤狐盘已全退，701 还停在待付款
  { memberId: 'demo-b', purchaseKey: 'PD-DEMO-LIP-702', status: 'paid', orderedAt: '2026-12-03T20:05:00+08:00' },
  { memberId: 'demo-b', purchaseKey: 'PD-DEMO-RF13', status: 'refunded', quantity: 1, refundedQuantity: 1, orderedAt: '2026-11-20T11:00:00+08:00' },
  { memberId: 'demo-b', purchaseKey: 'PD-DEMO-LIP-701', status: 'pending', orderedAt: '2026-12-10T18:30:00+08:00' },
];

const NEW_DEMO_PURCHASES = ['PD-DEMO-SOFT-BROWN', 'PD-DEMO-PETAL-BLUSH'];

function addDemoPurchases(db) {
  // Bring earlier classroom demo databases forward while preserving their existing orders.
  const insert = db.prepare(`
    INSERT INTO orders (member_id, purchase_key, status, ordered_at)
    SELECT 'demo-a', ?, 'completed', '2026-12-12T12:00:00+08:00'
    WHERE EXISTS (SELECT 1 FROM members WHERE id = 'demo-a')
      AND NOT EXISTS (SELECT 1 FROM orders WHERE member_id = 'demo-a' AND purchase_key = ?)
  `);
  for (const key of NEW_DEMO_PURCHASES) insert.run(key, key);
}

export function openDb({ reset = false } = {}) {
  mkdirSync(dirname(DB_PATH), { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  if (reset) {
    db.exec('DELETE FROM preference_events; DELETE FROM looks; DELETE FROM sessions; DELETE FROM orders; DELETE FROM members;');
  }
  seedIfEmpty(db);
  addDemoPurchases(db);
  return db;
}

export function seedIfEmpty(db) {
  const count = db.prepare('SELECT COUNT(*) AS n FROM members').get().n;
  if (count > 0) return false;

  const insertMember = db.prepare(
    'INSERT INTO members (id, name, tier, member_code, birthday_month, birthday_day) VALUES (?, ?, ?, ?, ?, ?)',
  );
  const insertOrder = db.prepare(
    'INSERT INTO orders (member_id, purchase_key, status, quantity, refunded_quantity, ordered_at) VALUES (?, ?, ?, ?, ?, ?)',
  );

  db.exec('BEGIN');
  try {
    for (const member of MEMBERS) {
      insertMember.run(
        member.id,
        member.name,
        member.tier,
        member.memberCode,
        member.birthdayMonth,
        member.birthdayDay,
      );
    }
    for (const order of ORDERS) {
      insertOrder.run(
        order.memberId,
        order.purchaseKey,
        order.status,
        order.quantity ?? 1,
        order.refundedQuantity ?? 0,
        order.orderedAt,
      );
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return true;
}

export function resetDatabase() {
  mkdirSync(dirname(DB_PATH), { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  db.exec('DELETE FROM preference_events; DELETE FROM looks; DELETE FROM sessions; DELETE FROM orders; DELETE FROM members;');
  const seeded = seedIfEmpty(db);
  addDemoPurchases(db);
  db.close();
  return { seeded, dbPath: DB_PATH, existed: existsSync(DB_PATH) };
}

export function publicMember(row) {
  if (!row) return null;
  const birthday = row.birthday_month && row.birthday_day
    ? `${String(row.birthday_month).padStart(2, '0')}-${String(row.birthday_day).padStart(2, '0')}`
    : null;
  return {
    id: row.id,
    name: row.name,
    tier: row.tier,
    memberCode: row.member_code,
    birthday,
  };
}
