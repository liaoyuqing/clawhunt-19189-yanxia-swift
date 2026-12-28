// 公开读取与会话接口：登录、元数据、巢箱列表/详情/历史、公共进度。
import express from 'express';
import crypto from 'node:crypto';
import { ApiError, parseIdParam } from './http.mjs';
import { hashPassword } from './seed-data.mjs';
import { currentSeason, seasonDomain, publicUser, activeClaimStateMap, workflowProgressMap, boxWorkflowView } from './workflow.mjs';

export function registerPublicRoutes(router, db, options) {
  const todayFn = options.today;

  router.post('/auth/login', (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!username || !password) throw new ApiError(400, 'VALIDATION_ERROR', '请填写账号和口令');
    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    if (!user) throw new ApiError(401, 'UNAUTHENTICATED', '账号或口令不正确');
    const expected = Buffer.from(hashPassword(user.username, password), 'hex');
    const stored = Buffer.from(user.password_hash, 'hex');
    const ok = expected.length === stored.length && crypto.timingSafeEqual(expected, stored);
    if (!ok) throw new ApiError(401, 'UNAUTHENTICATED', '账号或口令不正确');
    const token = crypto.randomBytes(24).toString('hex');
    db.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)').run(token, user.id, new Date().toISOString());
    res.setHeader('Set-Cookie', 'yx_sid=' + token + '; HttpOnly; SameSite=Lax; Path=/');
    res.json({ user: publicUser(user) });
  });

  router.post('/auth/logout', (req, res) => {
    const header = req.headers.cookie || '';
    const match = /(?:^|;\s*)yx_sid=([^;]*)/.exec(header);
    if (match && match[1]) db.prepare('DELETE FROM sessions WHERE token = ?').run(decodeURIComponent(match[1]));
    res.setHeader('Set-Cookie', 'yx_sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
    res.json({ ok: true });
  });

  router.get('/me', (req, res) => {
    res.json({ user: publicUser(req.user) });
  });

  router.get('/meta', (req, res) => {
    const seasons = db.prepare('SELECT * FROM seasons ORDER BY year ASC').all().map(seasonDomain);
    const current = currentSeason(db);
    const zones = db.prepare('SELECT id, code, name, city FROM zones ORDER BY id ASC').all();
    res.json({ today: todayFn(), currentSeason: seasonDomain(current), seasons, zones });
  });

  router.get('/boxes', (req, res) => {
    const season = currentSeason(db);
    let zoneId = null;
    if (req.query.zone !== undefined && req.query.zone !== '' && req.query.zone !== 'all') {
      zoneId = parseIdParam(req.query.zone);
      if (!zoneId) throw new ApiError(400, 'VALIDATION_ERROR', '片区编号不合法');
      const zone = db.prepare('SELECT id FROM zones WHERE id = ?').get(zoneId);
      if (!zone) throw new ApiError(400, 'VALIDATION_ERROR', '片区不存在');
    }
    const occupancy = req.query.occupancy === undefined || req.query.occupancy === '' ? 'all' : String(req.query.occupancy);
    if (!['all', 'occupied', 'vacant'].includes(occupancy)) throw new ApiError(400, 'VALIDATION_ERROR', '占巢状态只能是 all、occupied 或 vacant');

    const clauses = ['s.season_id = ?'];
    const params = [season.id];
    if (zoneId) { clauses.push('b.zone_id = ?'); params.push(zoneId); }
    if (occupancy !== 'all') { clauses.push('s.occupancy = ?'); params.push(occupancy); }
    const rows = db.prepare('SELECT b.id, b.code, b.name, b.zone_id, z.name AS zone_name, b.habitat, b.map_x, b.map_y, b.installed_year, s.occupancy FROM boxes b JOIN zones z ON z.id = b.zone_id JOIN season_states s ON s.box_id = b.id WHERE ' + clauses.join(' AND ') + ' ORDER BY b.id ASC').all(...params);
    const claimMap = activeClaimStateMap(db, season.id);
    const boxes = rows.map(row => ({
      id: row.id,
      code: row.code,
      name: row.name,
      zoneId: row.zone_id,
      zoneName: row.zone_name,
      habitat: row.habitat,
      mapX: row.map_x,
      mapY: row.map_y,
      installedYear: row.installed_year,
      occupancy: row.occupancy,
      claimState: claimMap.get(row.id) || 'none'
    }));
    res.json({ season: seasonDomain(season), boxes, total: boxes.length });
  });

  router.get('/progress', (req, res) => {
    const season = currentSeason(db);
    const zones = db.prepare('SELECT id, name FROM zones ORDER BY id ASC').all();
    const statRows = db.prepare("SELECT b.zone_id AS zone_id, COUNT(*) AS box_count, SUM(CASE WHEN s.occupancy = 'occupied' THEN 1 ELSE 0 END) AS occupied_count, SUM(CASE WHEN s.occupancy = 'vacant' THEN 1 ELSE 0 END) AS vacant_count FROM boxes b JOIN season_states s ON s.box_id = b.id AND s.season_id = ? GROUP BY b.zone_id").all(season.id);
    const statMap = new Map(statRows.map(r => [r.zone_id, r]));
    const flowMap = workflowProgressMap(db, season.id);
    const totals = { boxCount: 0, occupiedCount: 0, vacantCount: 0, pendingClaims: 0, approvedClaims: 0, draftObservations: 0, submittedObservations: 0, verifiedObservations: 0, returnedObservations: 0 };
    const list = zones.map(zone => {
      const stat = statMap.get(zone.id) || { box_count: 0, occupied_count: 0, vacant_count: 0 };
      const flow = flowMap.get(zone.id) || { pendingClaims: 0, approvedClaims: 0, draftObservations: 0, submittedObservations: 0, verifiedObservations: 0, returnedObservations: 0 };
      const item = {
        zoneId: zone.id,
        zoneName: zone.name,
        boxCount: stat.box_count,
        occupiedCount: stat.occupied_count,
        vacantCount: stat.vacant_count,
        pendingClaims: flow.pendingClaims,
        approvedClaims: flow.approvedClaims,
        draftObservations: flow.draftObservations,
        submittedObservations: flow.submittedObservations,
        verifiedObservations: flow.verifiedObservations,
        returnedObservations: flow.returnedObservations
      };
      for (const key of Object.keys(totals)) totals[key] += item[key];
      return item;
    });
    res.json({ season: seasonDomain(season), zones: list, totals });
  });

  router.get('/boxes/:id', (req, res) => {
    const id = parseIdParam(req.params.id);
    const box = id ? db.prepare('SELECT b.*, z.name AS zone_name FROM boxes b JOIN zones z ON z.id = b.zone_id WHERE b.id = ?').get(id) : null;
    if (!box) throw new ApiError(404, 'NOT_FOUND', '巢箱不存在');
    const season = currentSeason(db);
    const state = db.prepare('SELECT occupancy FROM season_states WHERE season_id = ? AND box_id = ?').get(season.id, box.id);
    if (!state) throw new ApiError(404, 'NOT_FOUND', '巢箱本季没有记录');
    const history = db.prepare('SELECT r.*, s.year AS season_year, s.name AS season_name FROM season_records r JOIN seasons s ON s.id = r.season_id WHERE r.box_id = ? AND s.is_current = 0 ORDER BY s.year ASC, r.id ASC').all(box.id).map(row => ({
      seasonId: row.season_id,
      seasonYear: row.season_year,
      seasonName: row.season_name,
      adultCount: row.adult_count,
      eggCount: row.egg_count,
      chickCount: row.chick_count,
      outcome: row.outcome,
      note: row.note,
      recordedBy: row.recorded_by,
      recordedOn: row.recorded_on
    }));
    const step = boxWorkflowView(db, req.user, box, season);
    res.json({
      box: {
        id: box.id,
        code: box.code,
        name: box.name,
        zoneId: box.zone_id,
        zoneName: box.zone_name,
        habitat: box.habitat,
        mapX: box.map_x,
        mapY: box.map_y,
        installedYear: box.installed_year
      },
      season: seasonDomain(season),
      occupancy: state.occupancy,
      history,
      claimState: step.claimState,
      claims: step.claims,
      observations: step.observations,
      allowedActions: step.allowedActions
    });
  });
}
