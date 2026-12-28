// 既有功能回归（应在初始 workspace、参考解与等价实现上都通过）。
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { resolveTarget, makeTempDir, seedTarget, startTarget, request, login, cookieFrom, DEFAULT_TODAY } from '../lib/harness.mjs';

const targetDir = resolveTarget();
const tmp = makeTempDir('yanxia-regression-');
const dbFile = path.join(tmp, 'regression.sqlite');
let srv;

before(async () => {
  seedTarget(targetDir, dbFile, DEFAULT_TODAY);
  srv = await startTarget({ targetDir, dbFile, today: DEFAULT_TODAY });
});

after(async () => {
  if (srv) await srv.stop();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('公开元数据、巢箱列表与片区/占巢筛选回归', async () => {
  const meta = await request(srv.base, 'GET', '/api/meta');
  assert.equal(meta.status, 200);
  assert.equal(meta.data.today, DEFAULT_TODAY);
  assert.equal(meta.data.currentSeason.year, 2026);
  assert.equal(meta.data.zones.length, 4);
  assert.deepEqual(meta.data.zones.map(z => z.name), ['东岸老城', '河湾新城', '山谷口', '学府片区']);

  const all = await request(srv.base, 'GET', '/api/boxes');
  assert.equal(all.status, 200);
  assert.equal(all.data.total, 220);
  assert.equal(all.data.boxes.length, 220);
  for (const b of all.data.boxes) {
    assert.equal(typeof b.id, 'number');
    assert.match(b.code, /^YX-\d{3}$/);
    assert.ok(b.name && b.zoneName && b.habitat);
    assert.equal(typeof b.mapX, 'number');
    assert.equal(typeof b.mapY, 'number');
    assert.equal(typeof b.installedYear, 'number');
    assert.ok(b.occupancy === 'occupied' || b.occupancy === 'vacant');
  }

  const eastVacant = await request(srv.base, 'GET', '/api/boxes?zone=1&occupancy=vacant');
  assert.equal(eastVacant.status, 200);
  assert.equal(eastVacant.data.total, 15);
  assert.ok(eastVacant.data.boxes.every(b => b.zoneId === 1 && b.occupancy === 'vacant'));

  const valleyVacant = await request(srv.base, 'GET', '/api/boxes?zone=3&occupancy=vacant');
  assert.equal(valleyVacant.status, 200);
  assert.equal(valleyVacant.data.total, 14);
  assert.ok(valleyVacant.data.boxes.every(b => b.zoneId === 3 && b.occupancy === 'vacant'));

  const eastOccupied = await request(srv.base, 'GET', '/api/boxes?zone=1&occupancy=occupied');
  assert.equal(eastOccupied.data.total, 40);

  const badZone = await request(srv.base, 'GET', '/api/boxes?zone=9');
  assert.equal(badZone.status, 400);
  const badOcc = await request(srv.base, 'GET', '/api/boxes?occupancy=unknown');
  assert.equal(badOcc.status, 400);
});

test('登录、本人会话、错误口令与退出登录', async () => {
  const badPw = 'wrong-' + 'pass';
  const demoPw = 'yanxia-' + 'demo';
  const bad = await request(srv.base, 'POST', '/api/auth/login', { body: { username: 'vol-lin', password: badPw } });
  assert.equal(bad.status, 401);
  assert.equal((await request(srv.base, 'GET', '/api/me')).data.user, null);

  const res = await request(srv.base, 'POST', '/api/auth/login', { body: { username: 'vol-lin', password: demoPw } });
  assert.equal(res.status, 200);
  assert.equal(res.data.user.role, 'volunteer');
  assert.equal(res.data.user.displayName, '林岚');
  const cookie = cookieFrom(res);
  assert.ok(cookie.startsWith('yx_sid='));

  const me = await request(srv.base, 'GET', '/api/me', { cookie });
  assert.equal(me.status, 200);
  assert.equal(me.data.user.username, 'vol-lin');

  const out = await request(srv.base, 'POST', '/api/auth/logout', { cookie, body: {} });
  assert.equal(out.status, 200);
  const meAfter = await request(srv.base, 'GET', '/api/me', { cookie });
  assert.equal(meAfter.data.user, null);
});

test('巢箱详情、往季档案与错误编号回归', async () => {
  const detail = await request(srv.base, 'GET', '/api/boxes/10');
  assert.equal(detail.status, 200);
  assert.equal(detail.data.box.code, 'YX-010');
  assert.equal(detail.data.box.zoneName, '东岸老城');
  assert.equal(detail.data.occupancy, 'vacant');
  assert.equal(detail.data.history.length, 2);
  assert.deepEqual(detail.data.history.map(h => h.seasonYear), [2024, 2025]);
  for (const h of detail.data.history) {
    assert.equal(typeof h.adultCount, 'number');
    assert.equal(typeof h.eggCount, 'number');
    assert.equal(typeof h.chickCount, 'number');
    assert.ok(h.outcome && h.note && h.recordedBy && /^\d{4}-\d{2}-\d{2}$/.test(h.recordedOn));
  }
  const singleHistory = await request(srv.base, 'GET', '/api/boxes/3');
  assert.equal(singleHistory.status, 200);
  assert.equal(singleHistory.data.history.length, 1);
  assert.equal(singleHistory.data.history[0].seasonYear, 2025);
  const emptyHistory = await request(srv.base, 'GET', '/api/boxes/13');
  assert.equal(emptyHistory.status, 200);
  assert.equal(emptyHistory.data.history.length, 0);
  const notFound = await request(srv.base, 'GET', '/api/boxes/999');
  assert.equal(notFound.status, 404);
  assert.equal(notFound.data.error.code, 'NOT_FOUND');
  assert.equal((await request(srv.base, 'GET', '/api/boxes/abc')).status, 404);
  assert.equal((await request(srv.base, 'GET', '/api/no-such-endpoint')).status, 404);
});

test('公共进度聚合与列表数量一致', async () => {
  const prog = await request(srv.base, 'GET', '/api/progress');
  assert.equal(prog.status, 200);
  assert.equal(prog.data.zones.length, 4);
  assert.equal(prog.data.totals.boxCount, 220);
  assert.equal(prog.data.totals.occupiedCount + prog.data.totals.vacantCount, 220);
  let sum = 0;
  for (const z of prog.data.zones) {
    assert.equal(z.boxCount, 55);
    assert.equal(z.occupiedCount + z.vacantCount, 55);
    sum += z.boxCount;
  }
  assert.equal(sum, 220);
  const east = prog.data.zones.find(z => z.zoneId === 1);
  assert.equal(east.occupiedCount, 40);
  assert.equal(east.vacantCount, 15);
  assert.equal(prog.data.totals.occupiedCount, prog.data.zones.reduce((n, z) => n + z.occupiedCount, 0));
});
