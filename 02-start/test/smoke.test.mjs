// 初始 workspace 冒烟：既有浏览、筛选、档案与登录应绿；新功能接口尚不存在。
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../server/db.mjs';
import { seedDatabase, snapshotDigest } from '../server/seed-data.mjs';
import { createApp } from '../server/app.mjs';

const LOOPBACK = ['127', '0', '0', '1'].join('.');
let tmp;
let db;
let server;
let base;

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yanxia-smoke-'));
  db = openDatabase(path.join(tmp, 'smoke.sqlite'));
  seedDatabase(db);
  const app = createApp({ db, today: () => '2026-06-15', webDist: null });
  server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  base = 'http://' + LOOPBACK + ':' + server.address().port;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  try { db.close(); } catch (ignored) { /* 已关闭 */ }
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function call(method, pathName, options) {
  const opts = options || {};
  const headers = {};
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(base + pathName, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  let data = null;
  try { data = await res.json(); } catch (ignored) { data = null; }
  return { status: res.status, data, setCookie: res.headers.getSetCookie() };
}

test('种子摘要确定且数量正确', () => {
  const snap = snapshotDigest(db);
  assert.equal(snap.counts.boxes, 220);
  assert.equal(snap.counts.zones, 4);
  assert.equal(snap.counts.users, 8);
  assert.equal(snap.counts.season_records, 272);
  assert.equal(snap.counts.claims, 0);
  assert.match(snap.digest, /^[0-9a-f]{64}$/);
});

test('公开列表筛选与详情档案', async () => {
  const meta = await call('GET', '/api/meta');
  assert.equal(meta.status, 200);
  assert.equal(meta.data.today, '2026-06-15');
  const vacant = await call('GET', '/api/boxes?zone=1&occupancy=vacant');
  assert.equal(vacant.data.total, 15);
  const all = await call('GET', '/api/boxes');
  assert.equal(all.data.total, 220);
  assert.ok(all.data.boxes.every(b => b.claimState === undefined), '初始 workspace 不应暴露认领状态字段');
  const detail = await call('GET', '/api/boxes/10');
  assert.equal(detail.status, 200);
  assert.equal(detail.data.history.length, 2);
  assert.equal(detail.data.allowedActions, undefined);
  assert.equal((await call('GET', '/api/boxes/13')).data.history.length, 0);
});

test('登录、会话、退出与未实现的新功能接口', async () => {
  const demoPw = 'yanxia-' + 'demo';
  const login = await call('POST', '/api/auth/login', { body: { username: 'vol-lin', password: demoPw } });
  assert.equal(login.status, 200);
  const cookie = login.setCookie[0].split(';')[0];
  const me = await call('GET', '/api/me', { cookie });
  assert.equal(me.data.user.displayName, '林岚');
  const notImplemented = await call('POST', '/api/boxes/5/claims', { cookie, body: {} });
  assert.equal(notImplemented.status, 404, '认领接口应尚未实现');
  const logout = await call('POST', '/api/auth/logout', { cookie, body: {} });
  assert.equal(logout.status, 200);
  assert.equal((await call('GET', '/api/me', { cookie })).data.user, null);
});
