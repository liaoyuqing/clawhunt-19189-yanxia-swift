// 认领与观测的业务规则：权限、状态迁移、版本、唯一约束与查询装饰。
import { ApiError, requireUser, requireRole, parseVersion, parseIdParam, isUniqueViolation } from './http.mjs';
import { withTx } from './db.mjs';
import { isValidDateText, charLength } from './clock.mjs';

export const CLAIM_STATUSES = ['pending', 'approved', 'rejected', 'withdrawn'];
export const OBS_STATUSES = ['draft', 'submitted', 'verified', 'returned'];
const EDITABLE_OBS = ['draft', 'returned'];

const CLAIM_SELECT = 'SELECT c.*, u.display_name AS volunteer_name, d.display_name AS decided_by_name FROM claims c JOIN users u ON u.id = c.volunteer_id LEFT JOIN users d ON d.id = c.decided_by';
const OBS_SELECT = 'SELECT o.*, c.box_id AS box_id, c.volunteer_id AS volunteer_id, c.season_id AS season_id, b.zone_id AS zone_id, u.display_name AS volunteer_name, v.display_name AS verified_by_name, r.display_name AS returned_by_name FROM observations o JOIN claims c ON c.id = o.claim_id JOIN users u ON u.id = c.volunteer_id JOIN boxes b ON b.id = c.box_id LEFT JOIN users v ON v.id = o.verified_by LEFT JOIN users r ON r.id = o.returned_by';

function nowIso() { return new Date().toISOString(); }

export function currentSeason(db) {
  const row = db.prepare('SELECT * FROM seasons WHERE is_current = 1 ORDER BY id DESC LIMIT 1').get();
  if (!row) throw new ApiError(500, 'INTERNAL', '未配置当前繁殖季');
  return row;
}

export function seasonDomain(row) {
  return { id: row.id, year: row.year, name: row.name, startsOn: row.starts_on, endsOn: row.ends_on, isCurrent: row.is_current === 1 };
}

export function publicUser(row) {
  if (!row) return null;
  return { id: row.id, username: row.username, displayName: row.display_name, role: row.role, zoneId: row.zone_id };
}

export function claimDto(row) {
  return {
    id: row.id,
    seasonId: row.season_id,
    boxId: row.box_id,
    volunteerId: row.volunteer_id,
    volunteerName: row.volunteer_name || null,
    status: row.status,
    rejectReason: row.reject_reason == null ? null : row.reject_reason,
    appliedAt: row.applied_at,
    decidedAt: row.decided_at == null ? null : row.decided_at,
    decidedBy: row.decided_by == null ? null : row.decided_by,
    decidedByName: row.decided_by_name || null,
    decidedOn: row.decided_on == null ? null : row.decided_on,
    version: row.version
  };
}

export function observationDto(row) {
  return {
    id: row.id,
    claimId: row.claim_id,
    boxId: row.box_id,
    visitDate: row.visit_date,
    adultCount: row.adult_count == null ? null : row.adult_count,
    eggCount: row.egg_count == null ? null : row.egg_count,
    chickCount: row.chick_count == null ? null : row.chick_count,
    note: row.note == null ? null : row.note,
    status: row.status,
    returnNote: row.return_note == null ? null : row.return_note,
    submittedAt: row.submitted_at == null ? null : row.submitted_at,
    verifiedAt: row.verified_at == null ? null : row.verified_at,
    verifiedBy: row.verified_by == null ? null : row.verified_by,
    verifiedByName: row.verified_by_name || null,
    returnedAt: row.returned_at == null ? null : row.returned_at,
    returnedBy: row.returned_by == null ? null : row.returned_by,
    returnedByName: row.returned_by_name || null,
    updatedAt: row.updated_at,
    version: row.version
  };
}

export function getClaimRow(db, id) {
  return db.prepare(CLAIM_SELECT + ' WHERE c.id = ?').get(id);
}

export function getObservationRow(db, id) {
  return db.prepare(OBS_SELECT + ' WHERE o.id = ?').get(id);
}

export function getBoxRow(db, id) {
  return db.prepare('SELECT b.*, z.name AS zone_name FROM boxes b JOIN zones z ON z.id = b.zone_id WHERE b.id = ?').get(id);
}

export function activeClaimStateMap(db, seasonId) {
  const rows = db.prepare("SELECT box_id, status FROM claims WHERE season_id = ? AND status IN ('pending', 'approved')").all(seasonId);
  const map = new Map();
  for (const row of rows) map.set(row.box_id, row.status);
  return map;
}

function claimActionsFor(user, boxZoneId, claim) {
  const acts = [];
  if (!user) return acts;
  if (user.role === 'volunteer' && claim.volunteer_id === user.id && claim.status === 'pending') acts.push('withdraw');
  if (user.role === 'coordinator' && boxZoneId === user.zone_id && claim.volunteer_id !== user.id && claim.status === 'pending') {
    acts.push('approve');
    acts.push('reject');
  }
  return acts;
}

function observationActionsFor(user, boxZoneId, obs) {
  const acts = [];
  if (!user) return acts;
  if (user.role === 'volunteer' && obs.volunteer_id === user.id && EDITABLE_OBS.includes(obs.status)) {
    acts.push('edit');
    acts.push('submit');
  }
  if (user.role === 'coordinator' && boxZoneId === user.zone_id && obs.volunteer_id !== user.id && obs.status === 'submitted') {
    acts.push('verify');
    acts.push('return');
  }
  return acts;
}

// 箱详情里的认领/观测可见范围与允许动作。
export function boxWorkflowView(db, user, box, season) {
  const claimsSql = CLAIM_SELECT + ' WHERE c.box_id = ? AND c.season_id = ?';
  const claimsParams = [box.id, season.id];
  const allActive = db.prepare(CLAIM_SELECT + " WHERE c.box_id = ? AND c.season_id = ? AND c.status IN ('pending', 'approved') ORDER BY c.id DESC").all(box.id, season.id);
  const claimState = allActive.length ? allActive[0].status : 'none';

  let claimRows = [];
  const isZoneCoordinator = !!user && user.role === 'coordinator' && user.zone_id === box.zone_id;
  if (isZoneCoordinator) {
    claimRows = db.prepare(claimsSql + ' ORDER BY c.id DESC').all(...claimsParams);
  } else if (user && user.role === 'volunteer') {
    claimRows = db.prepare(claimsSql + ' AND c.volunteer_id = ? ORDER BY c.id DESC').all(...claimsParams, user.id);
  }

  let obsRows = [];
  if (claimRows.length) {
    const marks = claimRows.map(() => '?').join(', ');
    obsRows = db.prepare(OBS_SELECT + ' WHERE o.claim_id IN (' + marks + ') ORDER BY o.visit_date DESC, o.id DESC').all(...claimRows.map(c => c.id));
  }

  const allowedActions = { applyClaim: false, claim: {}, createObservation: [], observation: {} };
  if (user && user.role === 'volunteer') {
    allowedActions.applyClaim = claimState === 'none';
    for (const c of claimRows) {
      const acts = claimActionsFor(user, box.zone_id, c);
      if (acts.length) allowedActions.claim[c.id] = acts;
      if (c.volunteer_id === user.id && c.status === 'approved') allowedActions.createObservation.push(c.id);
    }
  }
  if (isZoneCoordinator) {
    for (const c of claimRows) {
      const acts = claimActionsFor(user, box.zone_id, c);
      if (acts.length) allowedActions.claim[c.id] = acts;
    }
  }
  if (user) {
    for (const o of obsRows) {
      const acts = observationActionsFor(user, box.zone_id, o);
      if (acts.length) allowedActions.observation[o.id] = acts;
    }
  }

  return {
    claimState,
    claims: claimRows.map(claimDto),
    observations: obsRows.map(observationDto),
    allowedActions
  };
}

export function workflowProgressMap(db, seasonId) {
  const blank = () => ({ pendingClaims: 0, approvedClaims: 0, draftObservations: 0, submittedObservations: 0, verifiedObservations: 0, returnedObservations: 0 });
  const perZone = new Map();
  const ensure = (zoneId) => { if (!perZone.has(zoneId)) perZone.set(zoneId, blank()); return perZone.get(zoneId); };
  const claimRows = db.prepare('SELECT b.zone_id AS zone_id, c.status AS status, COUNT(*) AS n FROM claims c JOIN boxes b ON b.id = c.box_id WHERE c.season_id = ? GROUP BY b.zone_id, c.status').all(seasonId);
  for (const row of claimRows) {
    const slot = ensure(row.zone_id);
    if (row.status === 'pending') slot.pendingClaims += row.n;
    if (row.status === 'approved') slot.approvedClaims += row.n;
  }
  const obsRows = db.prepare('SELECT b.zone_id AS zone_id, o.status AS status, COUNT(*) AS n FROM observations o JOIN claims c ON c.id = o.claim_id JOIN boxes b ON b.id = c.box_id WHERE c.season_id = ? GROUP BY b.zone_id, o.status').all(seasonId);
  for (const row of obsRows) {
    const slot = ensure(row.zone_id);
    if (row.status === 'draft') slot.draftObservations += row.n;
    if (row.status === 'submitted') slot.submittedObservations += row.n;
    if (row.status === 'verified') slot.verifiedObservations += row.n;
    if (row.status === 'returned') slot.returnedObservations += row.n;
  }
  return perZone;
}

function bodyObject(req) {
  return req.body && typeof req.body === 'object' ? req.body : {};
}

function parseCount(value, label, required) {
  if (value === undefined || value === null || value === '') {
    if (required) throw new ApiError(400, 'VALIDATION_ERROR', label + '须为 0–20 的整数');
    return null;
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 20) {
    throw new ApiError(400, 'VALIDATION_ERROR', label + '须为 0–20 的整数');
  }
  return value;
}

function parseNote(value, label, maxChars) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (typeof value !== 'string') throw new ApiError(400, 'VALIDATION_ERROR', label + '须为文本');
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (charLength(trimmed) > maxChars) throw new ApiError(400, 'VALIDATION_ERROR', label + '不能超过 ' + maxChars + ' 字');
  return trimmed;
}

function validateVisitDate(value, season, claim, today) {
  if (!isValidDateText(value)) throw new ApiError(400, 'VALIDATION_ERROR', '观测日期须为 YYYY-MM-DD 的有效日期');
  if (value < season.starts_on || value > season.ends_on) throw new ApiError(400, 'VALIDATION_ERROR', '观测日期须在本繁殖季内');
  const approvedOn = claim.decided_on;
  if (!approvedOn || value < approvedOn) throw new ApiError(400, 'VALIDATION_ERROR', '观测日期不能早于认领批准日');
  if (value > today) throw new ApiError(400, 'VALIDATION_ERROR', '观测日期不能晚于服务端当日');
  return value;
}

function duplicateVisit(db, claimId, visitDate, excludeId) {
  const row = excludeId
    ? db.prepare('SELECT id FROM observations WHERE claim_id = ? AND visit_date = ? AND id <> ?').get(claimId, visitDate, excludeId)
    : db.prepare('SELECT id FROM observations WHERE claim_id = ? AND visit_date = ?').get(claimId, visitDate);
  return !!row;
}

function loadClaimForCoordinator(db, req) {
  const user = requireUser(req);
  requireRole(user, 'coordinator');
  const id = parseIdParam(req.params.id);
  const claim = id ? getClaimRow(db, id) : null;
  if (!claim) throw new ApiError(404, 'NOT_FOUND', '认领申请不存在');
  const box = getBoxRow(db, claim.box_id);
  if (!box || box.zone_id !== user.zone_id) throw new ApiError(403, 'FORBIDDEN', '只能处理本人片区的认领申请');
  if (claim.volunteer_id === user.id) throw new ApiError(403, 'FORBIDDEN', '不能审批本人提交的认领申请');
  return { user, claim, box };
}

function loadObservationForCoordinator(db, req) {
  const user = requireUser(req);
  requireRole(user, 'coordinator');
  const id = parseIdParam(req.params.id);
  const obs = id ? getObservationRow(db, id) : null;
  if (!obs) throw new ApiError(404, 'NOT_FOUND', '观测记录不存在');
  if (obs.zone_id !== user.zone_id) throw new ApiError(403, 'FORBIDDEN', '只能复核本人片区的观测记录');
  if (obs.volunteer_id === user.id) throw new ApiError(403, 'FORBIDDEN', '不能复核本人提交的观测记录');
  return { user, obs };
}

// 等价实现的写侧：所有写接口进入同一条 Promise 队列串行执行；状态迁移一律用带 version 与状态条件的 UPDATE，
// 更新未命中时再读当前行区分版本冲突与状态冲突；占用与同日唯一直接依赖数据库唯一索引兜底。
const VERSION_MESSAGE = '记录已被更新的请求修改，请刷新后重试';

export function createSerialQueue() {
  let tail = Promise.resolve();
  return function enqueue(task) {
    const run = tail.then(function () { return task(); });
    tail = run.then(function () { return undefined; }, function () { return undefined; });
    return run;
  };
}

export function registerWorkflowRoutes(router, db, options) {
  const todayFn = (options && options.today) || function () { return '2026-06-15'; };
  const enqueue = createSerialQueue();

  function send(handler) {
    return function (req, res, next) {
      enqueue(function () { return handler(req); }).then(function (out) {
        res.status(out.status).json(out.body);
      }).catch(next);
    };
  }

  function claimMiss(id, expected) {
    const cur = getClaimRow(db, id);
    if (!cur) throw new ApiError(404, 'NOT_FOUND', '认领申请不存在');
    if (cur.version !== expected) throw new ApiError(409, 'VERSION_CONFLICT', VERSION_MESSAGE);
    throw new ApiError(409, 'STATE_CONFLICT', '当前认领状态不允许该操作');
  }

  function observationMiss(id, expected) {
    const cur = getObservationRow(db, id);
    if (!cur) throw new ApiError(404, 'NOT_FOUND', '观测记录不存在');
    if (cur.version !== expected) throw new ApiError(409, 'VERSION_CONFLICT', VERSION_MESSAGE);
    throw new ApiError(409, 'STATE_CONFLICT', '当前观测状态不允许该操作');
  }

  router.post('/boxes/:boxId/claims', send(function (req) {
    const user = requireUser(req);
    requireRole(user, 'volunteer');
    const boxId = parseIdParam(req.params.boxId);
    const box = boxId ? getBoxRow(db, boxId) : null;
    if (!box) throw new ApiError(404, 'NOT_FOUND', '巢箱不存在');
    const season = currentSeason(db);
    let info;
    try {
      info = db.prepare("INSERT INTO claims (season_id, box_id, volunteer_id, status, applied_at, version) VALUES (?, ?, ?, 'pending', ?, 1)").run(season.id, box.id, user.id, nowIso());
    } catch (err) {
      if (isUniqueViolation(err)) throw new ApiError(409, 'STATE_CONFLICT', '该巢箱本季已有待审或已批准的认领');
      throw err;
    }
    return { status: 201, body: { claim: claimDto(getClaimRow(db, Number(info.lastInsertRowid))) } };
  }));

  router.post('/claims/:id/withdraw', send(function (req) {
    const user = requireUser(req);
    requireRole(user, 'volunteer');
    const id = parseIdParam(req.params.id);
    const head = id ? getClaimRow(db, id) : null;
    if (!head) throw new ApiError(404, 'NOT_FOUND', '认领申请不存在');
    if (head.volunteer_id !== user.id) throw new ApiError(403, 'FORBIDDEN', '只能撤回本人的认领申请');
    const expected = parseVersion(bodyObject(req));
    const info = db.prepare("UPDATE claims SET status = 'withdrawn', decided_at = ?, version = version + 1 WHERE id = ? AND version = ? AND status = 'pending'").run(nowIso(), id, expected);
    if (Number(info.changes) !== 1) claimMiss(id, expected);
    return { status: 200, body: { claim: claimDto(getClaimRow(db, id)) } };
  }));

  router.post('/claims/:id/approve', send(function (req) {
    const ctx = loadClaimForCoordinator(db, req);
    const id = ctx.claim.id;
    const expected = parseVersion(bodyObject(req));
    const info = db.prepare("UPDATE claims SET status = 'approved', decided_at = ?, decided_by = ?, decided_on = ?, version = version + 1 WHERE id = ? AND version = ? AND status = 'pending'").run(nowIso(), ctx.user.id, todayFn(), id, expected);
    if (Number(info.changes) !== 1) claimMiss(id, expected);
    return { status: 200, body: { claim: claimDto(getClaimRow(db, id)) } };
  }));

  router.post('/claims/:id/reject', send(function (req) {
    const ctx = loadClaimForCoordinator(db, req);
    const id = ctx.claim.id;
    const body = bodyObject(req);
    const expected = parseVersion(body);
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (!reason || charLength(reason) > 200) throw new ApiError(400, 'VALIDATION_ERROR', '驳回理由须为 1–200 字');
    const info = db.prepare("UPDATE claims SET status = 'rejected', reject_reason = ?, decided_at = ?, decided_by = ?, decided_on = ?, version = version + 1 WHERE id = ? AND version = ? AND status = 'pending'").run(reason, nowIso(), ctx.user.id, todayFn(), id, expected);
    if (Number(info.changes) !== 1) claimMiss(id, expected);
    return { status: 200, body: { claim: claimDto(getClaimRow(db, id)) } };
  }));

  router.post('/observations', send(function (req) {
    const user = requireUser(req);
    requireRole(user, 'volunteer');
    const body = bodyObject(req);
    const claimId = body.claimId;
    if (typeof claimId !== 'number' || !Number.isInteger(claimId) || claimId < 1) throw new ApiError(400, 'VALIDATION_ERROR', 'claimId 须为正整数');
    const claim = getClaimRow(db, claimId);
    if (!claim) throw new ApiError(404, 'NOT_FOUND', '认领申请不存在');
    if (claim.volunteer_id !== user.id) throw new ApiError(403, 'FORBIDDEN', '只能为本人认领新增观测');
    if (claim.status !== 'approved') throw new ApiError(409, 'STATE_CONFLICT', '只有已批准的认领可以新增观测');
    const season = db.prepare('SELECT * FROM seasons WHERE id = ?').get(claim.season_id);
    validateVisitDate(body.visitDate, season, claim, todayFn());
    const adultCount = parseCount(body.adultCount, '成鸟数', false);
    const eggCount = parseCount(body.eggCount, '卵数', false);
    const chickCount = parseCount(body.chickCount, '雏鸟数', false);
    const noteValue = parseNote(body.note, '备注', 300);
    const note = noteValue === undefined ? null : noteValue;
    let info;
    try {
      info = db.prepare("INSERT INTO observations (claim_id, visit_date, adult_count, egg_count, chick_count, note, status, updated_at, version) VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, 1)").run(claimId, body.visitDate, adultCount, eggCount, chickCount, note, nowIso());
    } catch (err) {
      if (isUniqueViolation(err)) throw new ApiError(409, 'STATE_CONFLICT', '同一认领同一观测日期已有记录');
      throw err;
    }
    return { status: 201, body: { observation: observationDto(getObservationRow(db, Number(info.lastInsertRowid))) } };
  }));

  router.patch('/observations/:id', send(function (req) {
    const user = requireUser(req);
    requireRole(user, 'volunteer');
    const id = parseIdParam(req.params.id);
    const head = id ? getObservationRow(db, id) : null;
    if (!head) throw new ApiError(404, 'NOT_FOUND', '观测记录不存在');
    if (head.volunteer_id !== user.id) throw new ApiError(403, 'FORBIDDEN', '只能修改本人认领的观测记录');
    const body = bodyObject(req);
    const expected = parseVersion(body);
    if (head.version !== expected) throw new ApiError(409, 'VERSION_CONFLICT', VERSION_MESSAGE);
    if (!EDITABLE_OBS.includes(head.status)) throw new ApiError(409, 'STATE_CONFLICT', '只有草稿或已退回的观测可以修改');
    const claim = getClaimRow(db, head.claim_id);
    const season = db.prepare('SELECT * FROM seasons WHERE id = ?').get(claim.season_id);
    const visitDate = body.visitDate !== undefined ? body.visitDate : head.visit_date;
    validateVisitDate(visitDate, season, claim, todayFn());
    const adultCount = body.adultCount !== undefined ? parseCount(body.adultCount, '成鸟数', false) : head.adult_count;
    const eggCount = body.eggCount !== undefined ? parseCount(body.eggCount, '卵数', false) : head.egg_count;
    const chickCount = body.chickCount !== undefined ? parseCount(body.chickCount, '雏鸟数', false) : head.chick_count;
    const noteValue = body.note !== undefined ? parseNote(body.note, '备注', 300) : head.note;
    const note = noteValue === undefined ? head.note : noteValue;
    let info;
    try {
      info = db.prepare('UPDATE observations SET visit_date = ?, adult_count = ?, egg_count = ?, chick_count = ?, note = ?, updated_at = ?, version = version + 1 WHERE id = ? AND version = ? AND status IN (\'draft\', \'returned\')').run(visitDate, adultCount, eggCount, chickCount, note, nowIso(), id, expected);
    } catch (err) {
      if (isUniqueViolation(err)) throw new ApiError(409, 'STATE_CONFLICT', '同一认领同一观测日期已有记录');
      throw err;
    }
    if (Number(info.changes) !== 1) observationMiss(id, expected);
    return { status: 200, body: { observation: observationDto(getObservationRow(db, id)) } };
  }));

  router.post('/observations/:id/submit', send(function (req) {
    const user = requireUser(req);
    requireRole(user, 'volunteer');
    const id = parseIdParam(req.params.id);
    const head = id ? getObservationRow(db, id) : null;
    if (!head) throw new ApiError(404, 'NOT_FOUND', '观测记录不存在');
    if (head.volunteer_id !== user.id) throw new ApiError(403, 'FORBIDDEN', '只能提交本人的观测记录');
    const expected = parseVersion(bodyObject(req));
    if (head.version !== expected) throw new ApiError(409, 'VERSION_CONFLICT', VERSION_MESSAGE);
    if (!EDITABLE_OBS.includes(head.status)) throw new ApiError(409, 'STATE_CONFLICT', '只有草稿或已退回的观测可以提交核验');
    const claim = getClaimRow(db, head.claim_id);
    const season = db.prepare('SELECT * FROM seasons WHERE id = ?').get(claim.season_id);
    validateVisitDate(head.visit_date, season, claim, todayFn());
    if (head.adult_count === null || head.egg_count === null || head.chick_count === null) throw new ApiError(400, 'VALIDATION_ERROR', '提交前须补齐成鸟数、卵数、雏鸟数');
    const info = db.prepare("UPDATE observations SET status = 'submitted', submitted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND version = ? AND status IN ('draft', 'returned')").run(nowIso(), nowIso(), id, expected);
    if (Number(info.changes) !== 1) observationMiss(id, expected);
    return { status: 200, body: { observation: observationDto(getObservationRow(db, id)) } };
  }));

  router.post('/observations/:id/verify', send(function (req) {
    const ctx = loadObservationForCoordinator(db, req);
    const id = ctx.obs.id;
    const expected = parseVersion(bodyObject(req));
    if (ctx.obs.version !== expected) throw new ApiError(409, 'VERSION_CONFLICT', VERSION_MESSAGE);
    if (ctx.obs.status !== 'submitted') throw new ApiError(409, 'STATE_CONFLICT', '只有待核验的观测可以核验通过');
    const info = db.prepare("UPDATE observations SET status = 'verified', verified_at = ?, verified_by = ?, updated_at = ?, version = version + 1 WHERE id = ? AND version = ? AND status = 'submitted'").run(nowIso(), ctx.user.id, nowIso(), id, expected);
    if (Number(info.changes) !== 1) observationMiss(id, expected);
    return { status: 200, body: { observation: observationDto(getObservationRow(db, id)) } };
  }));

  router.post('/observations/:id/return', send(function (req) {
    const ctx = loadObservationForCoordinator(db, req);
    const id = ctx.obs.id;
    const body = bodyObject(req);
    const expected = parseVersion(body);
    const note = typeof body.note === 'string' ? body.note.trim() : '';
    if (!note || charLength(note) > 300) throw new ApiError(400, 'VALIDATION_ERROR', '退回意见须为 1–300 字');
    if (ctx.obs.version !== expected) throw new ApiError(409, 'VERSION_CONFLICT', VERSION_MESSAGE);
    if (ctx.obs.status !== 'submitted') throw new ApiError(409, 'STATE_CONFLICT', '只有待核验的观测可以退回修改');
    const info = db.prepare("UPDATE observations SET status = 'returned', return_note = ?, returned_at = ?, returned_by = ?, updated_at = ?, version = version + 1 WHERE id = ? AND version = ? AND status = 'submitted'").run(note, nowIso(), ctx.user.id, nowIso(), id, expected);
    if (Number(info.changes) !== 1) observationMiss(id, expected);
    return { status: 200, body: { observation: observationDto(getObservationRow(db, id)) } };
  }));
}
