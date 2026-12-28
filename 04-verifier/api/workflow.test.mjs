// 功能与安全验收（API 层）：针对真实 Express + 隔离 SQLite 的 HTTP 测试。
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { resolveTarget, makeTempDir, seedTarget, startTarget, request, login, cookieFrom, DEFAULT_TODAY } from '../lib/harness.mjs';

const targetDir = resolveTarget();
const tmp = makeTempDir('yanxia-api-');
const dbFile = path.join(tmp, 'api.sqlite');
const TODAY = DEFAULT_TODAY;
const VACANT_BOX_A = 5;
const VACANT_BOX_B = 10;
let srv;
const cookies = {};
const ctx = {};

async function as(username) {
  if (!cookies[username]) {
    const demoPw = 'yanxia-' + 'demo';
    const res = await request(srv.base, 'POST', '/api/auth/login', { body: { username, password: demoPw } });
    assert.equal(res.status, 200, 'login ' + username);
    cookies[username] = cookieFrom(res);
    ctx[username] = res.data.user;
  }
  return cookies[username];
}
function call(method, pathName, options) {
  return request(srv.base, method, pathName, options);
}
async function setClock(today) {
  await srv.stop();
  srv = await startTarget({ targetDir, dbFile, today });
}
function expectError(res, status, code) {
  assert.equal(res.status, status, 'status for ' + res.text);
  assert.ok(res.data && res.data.error, 'error body: ' + res.text);
  if (code) assert.equal(res.data.error.code, code);
}

before(async () => {
  seedTarget(targetDir, dbFile, TODAY);
  srv = await startTarget({ targetDir, dbFile, today: TODAY });
});

after(async () => {
  if (srv) await srv.stop();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('公开基线与查询计数头', async () => {
  const meta = await call('GET', '/api/meta');
  assert.equal(meta.status, 200);
  assert.equal(meta.data.today, TODAY);
  const list = await call('GET', '/api/boxes?zone=1');
  assert.equal(list.status, 200);
  assert.equal(list.data.total, 55);
  const q = list.headers.get('x-yanxia-queries');
  assert.ok(q !== null, '查询计数响应头应存在');
  assert.ok(Number.isInteger(Number(q)) && Number(q) >= 1 && Number(q) <= 12, '查询次数 ' + q);
  const badJson = await call('POST', '/api/auth/login', { body: '{not-json' });
  expectError(badJson, 400, 'VALIDATION_ERROR');
});

test('未登录 401 与角色门禁 403，志愿者可申请认领', async () => {
  const noAuth = await call('POST', '/api/boxes/' + VACANT_BOX_A + '/claims', { body: {} });
  expectError(noAuth, 401, 'UNAUTHENTICATED');

  const guest = await as('guest-view');
  assert.equal(ctx['guest-view'].role, 'visitor');
  expectError(await call('POST', '/api/boxes/' + VACANT_BOX_A + '/claims', { cookie: guest, body: {} }), 403, 'FORBIDDEN');

  const coord = await as('coord-east');
  assert.equal(ctx['coord-east'].role, 'coordinator');
  expectError(await call('POST', '/api/boxes/' + VACANT_BOX_A + '/claims', { cookie: coord, body: {} }), 403, 'FORBIDDEN');

  const lin = await as('vol-lin');
  expectError(await call('POST', '/api/boxes/999/claims', { cookie: lin, body: {} }), 404, 'NOT_FOUND');

  const created = await call('POST', '/api/boxes/' + VACANT_BOX_A + '/claims', { cookie: lin, body: {} });
  assert.equal(created.status, 201);
  assert.equal(created.data.claim.status, 'pending');
  assert.equal(created.data.claim.version, 1);
  assert.equal(created.data.claim.volunteerId, ctx['vol-lin'].id);
  assert.equal(created.data.claim.volunteerName, '林岚');
  ctx.claimA = created.data.claim;
});

test('同季同箱唯一占用与不同角色的可见范围', async () => {
  const lin = await as('vol-lin');
  const zhou = await as('vol-zhou');
  const east = await as('coord-east');
  const bay = await as('coord-bay');

  expectError(await call('POST', '/api/boxes/' + VACANT_BOX_A + '/claims', { cookie: zhou, body: {} }), 409, 'STATE_CONFLICT');
  expectError(await call('POST', '/api/boxes/' + VACANT_BOX_A + '/claims', { cookie: lin, body: {} }), 409, 'STATE_CONFLICT');

  const guestDetail = await call('GET', '/api/boxes/' + VACANT_BOX_A + '?x=guest');
  assert.equal(guestDetail.status, 200);
  assert.equal(guestDetail.data.claimState, 'pending');
  assert.deepEqual(guestDetail.data.claims, []);
  assert.deepEqual(guestDetail.data.observations, []);
  assert.equal(guestDetail.data.allowedActions.applyClaim, false);
  assert.deepEqual(guestDetail.data.allowedActions.createObservation, []);

  const zhouDetail = await call('GET', '/api/boxes/' + VACANT_BOX_A, { cookie: zhou });
  assert.equal(zhouDetail.data.claimState, 'pending');
  assert.equal(zhouDetail.data.claims.length, 0, '志愿者不能看到他人的认领明细');

  const linDetail = await call('GET', '/api/boxes/' + VACANT_BOX_A, { cookie: lin });
  assert.equal(linDetail.data.claims.length, 1);
  assert.equal(linDetail.data.claims[0].id, ctx.claimA.id);
  assert.equal(linDetail.data.allowedActions.applyClaim, false);
  assert.deepEqual(linDetail.data.allowedActions.claim[ctx.claimA.id], ['withdraw']);

  const eastDetail = await call('GET', '/api/boxes/' + VACANT_BOX_A, { cookie: east });
  assert.equal(eastDetail.data.claims.length, 1);
  assert.deepEqual(eastDetail.data.allowedActions.claim[ctx.claimA.id], ['approve', 'reject']);

  const bayDetail = await call('GET', '/api/boxes/' + VACANT_BOX_A, { cookie: bay });
  assert.equal(bayDetail.data.claims.length, 0, '只能看到本片区的认领明细');
  assert.deepEqual(bayDetail.data.allowedActions.claim, {});
  assert.equal(bayDetail.data.claimState, 'pending');

  const prog = await call('GET', '/api/progress');
  const eastProg = prog.data.zones.find(z => z.zoneId === 1);
  assert.equal(eastProg.pendingClaims, 1);
  assert.equal(eastProg.approvedClaims, 0);
});

test('并发申请只产生一条有效认领', async () => {
  const lin = await as('vol-lin');
  const zhou = await as('vol-zhou');
  const xu = await as('vol-xu');
  const attempts = [lin, lin, zhou, zhou, xu, xu];
  const results = await Promise.all(attempts.map(cookie => call('POST', '/api/boxes/' + VACANT_BOX_B + '/claims', { cookie, body: {} })));
  const created = results.filter(r => r.status === 201);
  const conflicted = results.filter(r => r.status === 409);
  assert.equal(created.length, 1, '并发申请只能成功一条: ' + results.map(r => r.status).join(','));
  assert.equal(conflicted.length, 5);
  ctx.claimB = created[0].data.claim;
  assert.equal(ctx.claimB.status, 'pending');

  const east = await as('coord-east');
  const detail = await call('GET', '/api/boxes/' + VACANT_BOX_B, { cookie: east });
  assert.equal(detail.data.claims.length, 1);
  assert.equal(detail.data.claims[0].id, ctx.claimB.id);
  const prog = await call('GET', '/api/progress');
  assert.equal(prog.data.zones.find(z => z.zoneId === 1).pendingClaims, 2);
});

test('撤回、驳回理由校验、重新申请与批准', async () => {
  const lin = await as('vol-lin');
  const zhou = await as('vol-zhou');
  const east = await as('coord-east');
  const bay = await as('coord-bay');

  expectError(await call('POST', '/api/claims/' + ctx.claimA.id + '/withdraw', { cookie: lin, body: { expectedVersion: 999 } }), 409, 'VERSION_CONFLICT');
  const withdrawn = await call('POST', '/api/claims/' + ctx.claimA.id + '/withdraw', { cookie: lin, body: { expectedVersion: 1 } });
  assert.equal(withdrawn.status, 200);
  assert.equal(withdrawn.data.claim.status, 'withdrawn');
  assert.equal(withdrawn.data.claim.version, 2);
  expectError(await call('POST', '/api/claims/' + ctx.claimA.id + '/withdraw', { cookie: lin, body: { expectedVersion: 2 } }), 409, 'STATE_CONFLICT');

  const z1 = await call('POST', '/api/boxes/' + VACANT_BOX_A + '/claims', { cookie: zhou, body: {} });
  assert.equal(z1.status, 201, '撤回后释放可重新申请');
  ctx.claimZ1 = z1.data.claim;
  expectError(await call('POST', '/api/claims/' + ctx.claimZ1.id + '/withdraw', { cookie: lin, body: { expectedVersion: 1 } }), 403, 'FORBIDDEN');
  expectError(await call('POST', '/api/claims/' + ctx.claimZ1.id + '/withdraw', { cookie: zhou, body: {} }), 400, 'VALIDATION_ERROR');
  expectError(await call('POST', '/api/claims/' + ctx.claimZ1.id + '/withdraw', { cookie: zhou, body: { expectedVersion: 999 } }), 409, 'VERSION_CONFLICT');
  const z1Withdraw = await call('POST', '/api/claims/' + ctx.claimZ1.id + '/withdraw', { cookie: zhou, body: { expectedVersion: 1 } });
  assert.equal(z1Withdraw.status, 200);

  const a2 = await call('POST', '/api/boxes/' + VACANT_BOX_A + '/claims', { cookie: lin, body: {} });
  assert.equal(a2.status, 201);
  ctx.claimA2 = a2.data.claim;

  expectError(await call('POST', '/api/claims/' + ctx.claimA2.id + '/reject', { cookie: bay, body: { expectedVersion: 1, reason: '跨片区' } }), 403, 'FORBIDDEN');
  expectError(await call('POST', '/api/claims/' + ctx.claimA2.id + '/approve', { cookie: bay, body: { expectedVersion: 1 } }), 403, 'FORBIDDEN');
  expectError(await call('POST', '/api/claims/' + ctx.claimA2.id + '/reject', { cookie: east, body: { expectedVersion: 1, reason: '' } }), 400, 'VALIDATION_ERROR');
  expectError(await call('POST', '/api/claims/' + ctx.claimA2.id + '/reject', { cookie: east, body: { expectedVersion: 1, reason: '甲'.repeat(201) } }), 400, 'VALIDATION_ERROR');
  expectError(await call('POST', '/api/claims/' + ctx.claimA2.id + '/reject', { cookie: east, body: { expectedVersion: 1, reason: '   ' } }), 400, 'VALIDATION_ERROR');
  expectError(await call('POST', '/api/claims/' + ctx.claimA2.id + '/reject', { cookie: east, body: { expectedVersion: 5, reason: '巢箱靠近施工点，暂缓认领' } }), 409, 'VERSION_CONFLICT');
  const rejected = await call('POST', '/api/claims/' + ctx.claimA2.id + '/reject', { cookie: east, body: { expectedVersion: 1, reason: '巢箱靠近施工点，暂缓认领' } });
  assert.equal(rejected.status, 200);
  assert.equal(rejected.data.claim.status, 'rejected');
  assert.equal(rejected.data.claim.rejectReason, '巢箱靠近施工点，暂缓认领');
  assert.equal(rejected.data.claim.decidedOn, TODAY);
  assert.equal(rejected.data.claim.decidedByName, '沈砚');
  assert.equal(rejected.data.claim.version, 2);

  let linDetail = await call('GET', '/api/boxes/' + VACANT_BOX_A, { cookie: lin });
  assert.equal(linDetail.data.claimState, 'none');
  assert.equal(linDetail.data.allowedActions.applyClaim, true);

  const a3 = await call('POST', '/api/boxes/' + VACANT_BOX_A + '/claims', { cookie: lin, body: {} });
  assert.equal(a3.status, 201);
  ctx.claimA3 = a3.data.claim;
  expectError(await call('POST', '/api/claims/' + ctx.claimA3.id + '/approve', { cookie: lin, body: { expectedVersion: 1 } }), 403, 'FORBIDDEN');
  expectError(await call('POST', '/api/claims/' + ctx.claimA3.id + '/approve', { cookie: east, body: { expectedVersion: 999 } }), 409, 'VERSION_CONFLICT');
  const approved = await call('POST', '/api/claims/' + ctx.claimA3.id + '/approve', { cookie: east, body: { expectedVersion: 1 } });
  assert.equal(approved.status, 200);
  assert.equal(approved.data.claim.status, 'approved');
  assert.equal(approved.data.claim.decidedOn, TODAY);
  assert.equal(approved.data.claim.version, 2);
  expectError(await call('POST', '/api/claims/' + ctx.claimA3.id + '/approve', { cookie: east, body: { expectedVersion: 2 } }), 409, 'STATE_CONFLICT');
  expectError(await call('POST', '/api/claims/' + ctx.claimA3.id + '/reject', { cookie: east, body: { expectedVersion: 2, reason: '反悔' } }), 409, 'STATE_CONFLICT');
  expectError(await call('POST', '/api/claims/' + ctx.claimB.id + '/approve', { cookie: lin, body: { expectedVersion: ctx.claimB.version } }), 403, 'FORBIDDEN');

  linDetail = await call('GET', '/api/boxes/' + VACANT_BOX_A, { cookie: lin });
  assert.equal(linDetail.data.claimState, 'approved');
  assert.ok(linDetail.data.allowedActions.createObservation.indexOf(ctx.claimA3.id) !== -1);
  assert.equal(linDetail.data.allowedActions.applyClaim, false);
  assert.equal((linDetail.data.allowedActions.observation[1] || []).length, 0);

  const eastDetail = await call('GET', '/api/boxes/' + VACANT_BOX_A, { cookie: east });
  assert.deepEqual(eastDetail.data.allowedActions.createObservation, []);
  assert.equal(Object.keys(eastDetail.data.allowedActions.claim).length, 0);
  expectError(await call('POST', '/api/claims/' + ctx.claimB.id + '/reject', { cookie: bay, body: { expectedVersion: ctx.claimB.version, reason: '跨片区' } }), 403, 'FORBIDDEN');
});

test('观测草稿校验、版本冲突、边界值与提交完整性', async () => {
  const lin = await as('vol-lin');
  const zhou = await as('vol-zhou');
  const guest = await as('guest-view');
  const east = await as('coord-east');
  const claimId = ctx.claimA3.id;
  const baseBody = { claimId, visitDate: TODAY };

  expectError(await call('POST', '/api/observations', { body: baseBody }), 401, 'UNAUTHENTICATED');
  expectError(await call('POST', '/api/observations', { cookie: guest, body: baseBody }), 403, 'FORBIDDEN');
  expectError(await call('POST', '/api/observations', { cookie: east, body: baseBody }), 403, 'FORBIDDEN');
  expectError(await call('POST', '/api/observations', { cookie: zhou, body: baseBody }), 403, 'FORBIDDEN');

  const badCases = [
    { claimId, visitDate: '2026-06-14' },
    { claimId, visitDate: '2026-06-16' },
    { claimId, visitDate: '2026-04-30' },
    { claimId, visitDate: '2026-02-30' },
    { claimId },
    { claimId, visitDate: TODAY, adultCount: 21 },
    { claimId, visitDate: TODAY, adultCount: -1 },
    { claimId, visitDate: TODAY, adultCount: 1.5 },
    { claimId, visitDate: TODAY, adultCount: '3' },
    { claimId, visitDate: TODAY, note: '甲'.repeat(301) }
  ];
  for (const badCase of badCases) {
    const res = await call('POST', '/api/observations', { cookie: lin, body: badCase });
    expectError(res, 400, 'VALIDATION_ERROR');
  }
  expectError(await call('POST', '/api/observations', { cookie: lin, body: { claimId: 999999, visitDate: TODAY } }), 404, 'NOT_FOUND');

  const created = await call('POST', '/api/observations', { cookie: lin, body: { claimId, visitDate: TODAY, adultCount: 2, note: '初次巡护' } });
  assert.equal(created.status, 201);
  ctx.obs1 = created.data.observation;
  assert.equal(ctx.obs1.status, 'draft');
  assert.equal(ctx.obs1.version, 1);
  assert.equal(ctx.obs1.eggCount, null);
  assert.equal(ctx.obs1.chickCount, null);
  assert.equal(ctx.obs1.note, '初次巡护');

  expectError(await call('POST', '/api/observations', { cookie: lin, body: { claimId, visitDate: TODAY } }), 409, 'STATE_CONFLICT');
  const obsId = ctx.obs1.id;

  expectError(await call('POST', '/api/observations/' + obsId + '/submit', { cookie: lin, body: { expectedVersion: 1 } }), 400, 'VALIDATION_ERROR');
  let detail = await call('GET', '/api/boxes/' + VACANT_BOX_A, { cookie: lin });
  assert.equal(detail.data.observations[0].status, 'draft');
  assert.equal(detail.data.observations[0].version, 1);

  expectError(await call('PATCH', '/api/observations/' + obsId, { cookie: lin, body: { expectedVersion: 99, adultCount: 9 } }), 409, 'VERSION_CONFLICT');
  detail = await call('GET', '/api/boxes/' + VACANT_BOX_A, { cookie: lin });
  assert.equal(detail.data.observations[0].adultCount, 2, '版本过期不得覆盖');
  expectError(await call('PATCH', '/api/observations/' + obsId, { cookie: zhou, body: { expectedVersion: 1, adultCount: 9 } }), 403, 'FORBIDDEN');
  expectError(await call('PATCH', '/api/observations/' + obsId, { cookie: east, body: { expectedVersion: 1, adultCount: 9 } }), 403, 'FORBIDDEN');
  expectError(await call('POST', '/api/observations/' + obsId + '/verify', { cookie: east, body: { expectedVersion: 1 } }), 409, 'STATE_CONFLICT');
  expectError(await call('POST', '/api/observations/' + obsId + '/return', { cookie: east, body: { expectedVersion: 1, note: '草稿不可退回' } }), 409, 'STATE_CONFLICT');

  for (const badPatch of [
    { expectedVersion: 1, adultCount: 21 },
    { expectedVersion: 1, chickCount: -1 },
    { expectedVersion: 1, note: '甲'.repeat(301) },
    { expectedVersion: 1, visitDate: '2026-06-16' },
    { expectedVersion: '1', adultCount: 1 }
  ]) {
    expectError(await call('PATCH', '/api/observations/' + obsId, { cookie: lin, body: badPatch }), 400, 'VALIDATION_ERROR');
  }

  const patched = await call('PATCH', '/api/observations/' + obsId, { cookie: lin, body: { expectedVersion: 1, adultCount: 0, eggCount: 20, chickCount: 20, note: '复诊：边界值核对' } });
  assert.equal(patched.status, 200);
  assert.equal(patched.data.observation.version, 2);
  assert.equal(patched.data.observation.adultCount, 0);
  assert.equal(patched.data.observation.eggCount, 20);
  assert.equal(patched.data.observation.chickCount, 20);
  assert.equal(patched.data.observation.status, 'draft');

  expectError(await call('POST', '/api/observations/' + obsId + '/submit', { cookie: lin, body: { expectedVersion: 1 } }), 409, 'VERSION_CONFLICT');
  const submitted = await call('POST', '/api/observations/' + obsId + '/submit', { cookie: lin, body: { expectedVersion: 2 } });
  assert.equal(submitted.status, 200);
  assert.equal(submitted.data.observation.status, 'submitted');
  assert.equal(submitted.data.observation.version, 3);
  assert.ok(submitted.data.observation.submittedAt);
  ctx.obs1 = submitted.data.observation;

  expectError(await call('PATCH', '/api/observations/' + obsId, { cookie: lin, body: { expectedVersion: 3, note: '改已提交稿' } }), 409, 'STATE_CONFLICT');
  expectError(await call('POST', '/api/observations/' + obsId + '/submit', { cookie: lin, body: { expectedVersion: 3 } }), 409, 'STATE_CONFLICT');
  expectError(await call('POST', '/api/observations/' + obsId + '/verify', { cookie: east, body: { expectedVersion: 2 } }), 409, 'VERSION_CONFLICT');
});

test('退回意见校验、修改重提、核验与已核验只读', async () => {
  const lin = await as('vol-lin');
  const zhou = await as('vol-zhou');
  const east = await as('coord-east');
  const bay = await as('coord-bay');
  const obsId = ctx.obs1.id;

  expectError(await call('POST', '/api/observations/' + obsId + '/return', { cookie: bay, body: { expectedVersion: 3, note: '跨片区' } }), 403, 'FORBIDDEN');
  expectError(await call('POST', '/api/observations/' + obsId + '/return', { cookie: east, body: { expectedVersion: 3, note: '' } }), 400, 'VALIDATION_ERROR');
  expectError(await call('POST', '/api/observations/' + obsId + '/return', { cookie: east, body: { expectedVersion: 3, note: '甲'.repeat(301) } }), 400, 'VALIDATION_ERROR');
  expectError(await call('POST', '/api/observations/' + obsId + '/return', { cookie: east, body: { expectedVersion: 2, note: '版本过期' } }), 409, 'VERSION_CONFLICT');
  expectError(await call('POST', '/api/observations/' + obsId + '/return', { cookie: lin, body: { expectedVersion: 3, note: '志愿者不可退回' } }), 403, 'FORBIDDEN');

  const returned = await call('POST', '/api/observations/' + obsId + '/return', { cookie: east, body: { expectedVersion: 3, note: '请补充雏鸟数复核依据' } });
  assert.equal(returned.status, 200);
  assert.equal(returned.data.observation.status, 'returned');
  assert.equal(returned.data.observation.returnNote, '请补充雏鸟数复核依据');
  assert.equal(returned.data.observation.version, 4);

  expectError(await call('PATCH', '/api/observations/' + obsId, { cookie: zhou, body: { expectedVersion: 4, note: '他人修改' } }), 403, 'FORBIDDEN');
  const edited = await call('PATCH', '/api/observations/' + obsId, { cookie: lin, body: { expectedVersion: 4, chickCount: 18, note: '补充雏鸟出巢观察记录' } });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.observation.status, 'returned');
  assert.equal(edited.data.observation.chickCount, 18);
  assert.equal(edited.data.observation.version, 5);

  const resubmitted = await call('POST', '/api/observations/' + obsId + '/submit', { cookie: lin, body: { expectedVersion: 5 } });
  assert.equal(resubmitted.status, 200);
  assert.equal(resubmitted.data.observation.status, 'submitted');
  assert.equal(resubmitted.data.observation.version, 6);

  expectError(await call('POST', '/api/observations/' + obsId + '/verify', { cookie: lin, body: { expectedVersion: 6 } }), 403, 'FORBIDDEN');
  expectError(await call('POST', '/api/observations/' + obsId + '/verify', { cookie: east, body: { expectedVersion: 5 } }), 409, 'VERSION_CONFLICT');
  const verified = await call('POST', '/api/observations/' + obsId + '/verify', { cookie: east, body: { expectedVersion: 6 } });
  assert.equal(verified.status, 200);
  assert.equal(verified.data.observation.status, 'verified');
  assert.equal(verified.data.observation.version, 7);
  assert.equal(verified.data.observation.verifiedByName, '沈砚');
  assert.ok(verified.data.observation.verifiedAt);
  ctx.obs1 = verified.data.observation;

  expectError(await call('POST', '/api/observations/' + obsId + '/return', { cookie: east, body: { expectedVersion: 7, note: '已核验不可退回' } }), 409, 'STATE_CONFLICT');
  expectError(await call('POST', '/api/observations/' + obsId + '/verify', { cookie: east, body: { expectedVersion: 7 } }), 409, 'STATE_CONFLICT');
  expectError(await call('PATCH', '/api/observations/' + obsId, { cookie: lin, body: { expectedVersion: 7, note: '改已核验稿' } }), 409, 'STATE_CONFLICT');
  expectError(await call('POST', '/api/observations/' + obsId + '/submit', { cookie: lin, body: { expectedVersion: 7 } }), 409, 'STATE_CONFLICT');
  expectError(await call('POST', '/api/observations/' + obsId + '/return', { cookie: bay, body: { expectedVersion: 7, note: '跨片区' } }), 403, 'FORBIDDEN');

  const linDetail = await call('GET', '/api/boxes/' + VACANT_BOX_A, { cookie: lin });
  const linObs = linDetail.data.observations.find(o => o.id === obsId);
  assert.equal(linObs.status, 'verified');
  assert.equal((linDetail.data.allowedActions.observation[obsId] || []).length, 0);
  assert.deepEqual(linDetail.data.allowedActions.createObservation, [claimIdOrZero(ctx.claimA3.id)]);
  const eastDetail = await call('GET', '/api/boxes/' + VACANT_BOX_A, { cookie: east });
  assert.equal((eastDetail.data.allowedActions.observation[obsId] || []).length, 0);

  const prog = await call('GET', '/api/progress');
  const eastProg = prog.data.zones.find(z => z.zoneId === 1);
  assert.equal(eastProg.approvedClaims, 1);
  assert.equal(eastProg.verifiedObservations, 1);
  assert.equal(eastProg.submittedObservations, 0);
});
function claimIdOrZero(id) { return id; }

test('自审拒绝：SQL 夹具把认领与观测挂到协调员本人名下', async () => {
  const east = await as('coord-east');
  const fixture = new DatabaseSync(dbFile);
  let claimId;
  let obsId;
  try {
    const season = fixture.prepare('SELECT id FROM seasons WHERE is_current = 1').get();
    const info = fixture.prepare("INSERT INTO claims (season_id, box_id, volunteer_id, status, applied_at, decided_on, version) VALUES (?, 13, ?, 'approved', ?, ?, 1)").run(season.id, ctx['coord-east'].id, new Date().toISOString(), TODAY);
    claimId = Number(info.lastInsertRowid);
    const obsInfo = fixture.prepare("INSERT INTO observations (claim_id, visit_date, adult_count, egg_count, chick_count, note, status, submitted_at, updated_at, version) VALUES (?, ?, 1, 2, 1, '夹具观测', 'submitted', ?, ?, 1)").run(claimId, TODAY, new Date().toISOString(), new Date().toISOString());
    obsId = Number(obsInfo.lastInsertRowid);
  } finally {
    fixture.close();
  }
  expectError(await call('POST', '/api/claims/' + claimId + '/approve', { cookie: east, body: { expectedVersion: 1 } }), 403, 'FORBIDDEN');
  expectError(await call('POST', '/api/claims/' + claimId + '/reject', { cookie: east, body: { expectedVersion: 1, reason: '自审' } }), 403, 'FORBIDDEN');
  expectError(await call('POST', '/api/observations/' + obsId + '/verify', { cookie: east, body: { expectedVersion: 1 } }), 403, 'FORBIDDEN');
  expectError(await call('POST', '/api/observations/' + obsId + '/return', { cookie: east, body: { expectedVersion: 1, note: '自审' } }), 403, 'FORBIDDEN');
});

test('跨片区、游客与未登录的权限矩阵', async () => {
  const guest = await as('guest-view');
  const lin = await as('vol-lin');
  const bay = await as('coord-bay');
  const east = await as('coord-east');
  const obsId = ctx.obs1.id;

  expectError(await call('POST', '/api/claims/' + ctx.claimB.id + '/approve', { cookie: bay, body: { expectedVersion: ctx.claimB.version } }), 403, 'FORBIDDEN');
  expectError(await call('POST', '/api/claims/' + ctx.claimB.id + '/reject', { cookie: bay, body: { expectedVersion: ctx.claimB.version, reason: '跨片区' } }), 403, 'FORBIDDEN');
  expectError(await call('POST', '/api/observations', { cookie: guest, body: { claimId: ctx.claimA3.id, visitDate: TODAY } }), 403, 'FORBIDDEN');
  expectError(await call('POST', '/api/observations/' + obsId + '/verify', { cookie: guest, body: { expectedVersion: 7 } }), 403, 'FORBIDDEN');
  expectError(await call('POST', '/api/observations/' + obsId + '/verify', { body: { expectedVersion: 7 } }), 401, 'UNAUTHENTICATED');
  expectError(await call('POST', '/api/claims/' + ctx.claimB.id + '/withdraw', { body: { expectedVersion: 1 } }), 401, 'UNAUTHENTICATED');
  expectError(await call('POST', '/api/claims/' + ctx.claimA3.id + '/withdraw', { cookie: guest, body: { expectedVersion: 2 } }), 403, 'FORBIDDEN');
  expectError(await call('POST', '/api/claims/' + ctx.claimA3.id + '/withdraw', { cookie: lin, body: { expectedVersion: 2 } }), 409, 'STATE_CONFLICT');
  expectError(await call('PATCH', '/api/observations/' + obsId, { cookie: east, body: { expectedVersion: 7, note: '协调员改稿' } }), 403, 'FORBIDDEN');
  expectError(await call('POST', '/api/observations/99999/verify', { cookie: east, body: { expectedVersion: 1 } }), 404, 'NOT_FOUND');
});

test('时钟推进后的日期边界与同认领同日唯一', async () => {
  const lin = await as('vol-lin');
  const claimId = ctx.claimA3.id;
  await setClock('2026-06-20');
  const meta = await call('GET', '/api/meta');
  assert.equal(meta.data.today, '2026-06-20');

  const obs2 = await call('POST', '/api/observations', { cookie: lin, body: { claimId, visitDate: '2026-06-16', adultCount: 1, eggCount: 2, chickCount: 1, note: '补录' } });
  assert.equal(obs2.status, 201, '批准次日起的日期应可记录: ' + obs2.text);
  const obs3 = await call('POST', '/api/observations', { cookie: lin, body: { claimId, visitDate: '2026-06-20', adultCount: 1, eggCount: 2, chickCount: 1, note: '当日观测' } });
  assert.equal(obs3.status, 201, '等于服务端当日的日期应可记录');

  expectError(await call('POST', '/api/observations', { cookie: lin, body: { claimId, visitDate: '2026-06-21', adultCount: 1 } }), 400, 'VALIDATION_ERROR');
  expectError(await call('POST', '/api/observations', { cookie: lin, body: { claimId, visitDate: '2026-06-14', adultCount: 1 } }), 400, 'VALIDATION_ERROR');
  expectError(await call('POST', '/api/observations', { cookie: lin, body: { claimId, visitDate: '2026-06-16', adultCount: 1 } }), 409, 'STATE_CONFLICT');

  expectError(await call('PATCH', '/api/observations/' + obs3.data.observation.id, { cookie: lin, body: { expectedVersion: 1, visitDate: '2026-06-16' } }), 409, 'STATE_CONFLICT');
  expectError(await call('PATCH', '/api/observations/' + obs3.data.observation.id, { cookie: lin, body: { expectedVersion: 1, visitDate: '2026-06-21' } }), 400, 'VALIDATION_ERROR');
  const moved = await call('PATCH', '/api/observations/' + obs3.data.observation.id, { cookie: lin, body: { expectedVersion: 1, note: '当日观测，已复核' } });
  assert.equal(moved.status, 200);
  assert.equal(moved.data.observation.version, 2);

  const submitted = await call('POST', '/api/observations/' + obs2.data.observation.id + '/submit', { cookie: lin, body: { expectedVersion: 1 } });
  assert.equal(submitted.status, 200);
  assert.equal(submitted.data.observation.status, 'submitted');
});

test('性能观察：220 箱列表耗时与 SQL 次数（宽松上限）', async () => {
  const durations = [];
  let queryCounts = new Set();
  for (let i = 0; i < 7; i++) {
    const t0 = performance.now();
    const res = await call('GET', '/api/boxes?zone=1');
    const dt = performance.now() - t0;
    assert.equal(res.status, 200);
    assert.equal(res.data.total, 55);
    const q = res.headers.get('x-yanxia-queries');
    assert.ok(q !== null && Number(q) <= 12, 'SQL 次数应为常数级');
    queryCounts.add(Number(q));
    durations.push(dt);
  }
  const sorted = durations.slice().sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const max = sorted[sorted.length - 1];
  const vacant = await call('GET', '/api/boxes?zone=1&occupancy=vacant');
  assert.equal(vacant.data.total, 15);
  assert.ok(Number(vacant.headers.get('x-yanxia-queries')) <= 12);
  assert.ok(median < 1500, '中位耗时 ' + median.toFixed(1) + 'ms 超过宽松上限');
  assert.ok(max < 2500, '最大耗时 ' + max.toFixed(1) + 'ms 超过宽松上限');
  console.log('PERF api.list zone=1 boxes=55 runs=' + durations.length + ' medianMs=' + median.toFixed(2) + ' maxMs=' + max.toFixed(2) + ' sqlCounts=' + Array.from(queryCounts).join('/'));
});
