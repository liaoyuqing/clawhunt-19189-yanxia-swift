// SQLite 连接、模式与事务。初始 workspace 只含既有浏览/档案所需的表，不含认领与观测。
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
