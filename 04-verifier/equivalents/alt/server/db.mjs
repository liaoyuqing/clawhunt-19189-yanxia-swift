// SQLite 连接、模式与事务。参考解包含认领与观测两套新表。
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function defaultDbFile() {
  return process.env.YANXIA_DB || path.join(PKG_ROOT, 'data', 'yanxia.sqlite');
}

export const SCHEMA = [
  'PRAGMA foreign_keys = ON;',
  'CREATE TABLE IF NOT EXISTS zones (id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, city TEXT NOT NULL);',
  'CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN (\'visitor\', \'volunteer\', \'coordinator\')), zone_id INTEGER REFERENCES zones(id), password_hash TEXT NOT NULL);',
  'CREATE TABLE IF NOT EXISTS boxes (id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, zone_id INTEGER NOT NULL REFERENCES zones(id), habitat TEXT NOT NULL, map_x REAL NOT NULL, map_y REAL NOT NULL, installed_year INTEGER NOT NULL);',
  'CREATE TABLE IF NOT EXISTS seasons (id INTEGER PRIMARY KEY, year INTEGER NOT NULL, name TEXT NOT NULL, starts_on TEXT NOT NULL, ends_on TEXT NOT NULL, is_current INTEGER NOT NULL DEFAULT 0);',
  'CREATE TABLE IF NOT EXISTS season_states (season_id INTEGER NOT NULL REFERENCES seasons(id), box_id INTEGER NOT NULL REFERENCES boxes(id), occupancy TEXT NOT NULL CHECK (occupancy IN (\'occupied\', \'vacant\')), PRIMARY KEY (season_id, box_id));',
  'CREATE TABLE IF NOT EXISTS season_records (id INTEGER PRIMARY KEY, season_id INTEGER NOT NULL REFERENCES seasons(id), box_id INTEGER NOT NULL REFERENCES boxes(id), adult_count INTEGER NOT NULL, egg_count INTEGER NOT NULL, chick_count INTEGER NOT NULL, outcome TEXT NOT NULL, note TEXT NOT NULL, recorded_by TEXT NOT NULL, recorded_on TEXT NOT NULL);',
  'CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL);',
  'CREATE TABLE IF NOT EXISTS claims (id INTEGER PRIMARY KEY AUTOINCREMENT, season_id INTEGER NOT NULL REFERENCES seasons(id), box_id INTEGER NOT NULL REFERENCES boxes(id), volunteer_id INTEGER NOT NULL REFERENCES users(id), status TEXT NOT NULL CHECK (status IN (\'pending\', \'approved\', \'rejected\', \'withdrawn\')), reject_reason TEXT, applied_at TEXT NOT NULL, decided_at TEXT, decided_by INTEGER REFERENCES users(id), decided_on TEXT, version INTEGER NOT NULL DEFAULT 1);',
  'CREATE UNIQUE INDEX IF NOT EXISTS ux_claims_active ON claims(season_id, box_id) WHERE status IN (\'pending\', \'approved\');',
  'CREATE INDEX IF NOT EXISTS ix_claims_box ON claims(box_id, season_id);',
  'CREATE TABLE IF NOT EXISTS observations (id INTEGER PRIMARY KEY AUTOINCREMENT, claim_id INTEGER NOT NULL REFERENCES claims(id), visit_date TEXT NOT NULL, adult_count INTEGER, egg_count INTEGER, chick_count INTEGER, note TEXT, status TEXT NOT NULL DEFAULT \'draft\' CHECK (status IN (\'draft\', \'submitted\', \'verified\', \'returned\')), return_note TEXT, submitted_at TEXT, verified_at TEXT, verified_by INTEGER REFERENCES users(id), returned_at TEXT, returned_by INTEGER REFERENCES users(id), updated_at TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1);',
  'CREATE UNIQUE INDEX IF NOT EXISTS ux_observations_claim_date ON observations(claim_id, visit_date);',
  'CREATE INDEX IF NOT EXISTS ix_observations_claim ON observations(claim_id);'
].join('\n');

export function openDatabase(file) {
  const target = file || defaultDbFile();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const db = new DatabaseSync(target);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 3000;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  return db;
}

export function withTx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (ignored) { /* 回滚失败时保留原始错误 */ }
    throw err;
  }
}
