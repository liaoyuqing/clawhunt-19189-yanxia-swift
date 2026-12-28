// 合成种子数据：城区、账号、220 个巢箱、往季档案。全部由固定算法生成，无随机数。
import crypto from 'node:crypto';

export const DEMO_PASSWORD = 'yanxia-demo';

export const ZONES = [
  { id: 1, code: 'east', name: '东岸老城', city: '临川', center: [20, 20], habitats: ['城墙', '屋檐'] },
  { id: 2, code: 'bay', name: '河湾新城', city: '临川', center: [62, 18], habitats: ['桥洞', '屋檐'] },
  { id: 3, code: 'valley', name: '山谷口', city: '临川', center: [24, 52], habitats: ['山谷民居', '桥洞'] },
  { id: 4, code: 'campus', name: '学府片区', city: '临川', center: [66, 54], habitats: ['校园楼檐', '屋檐'] }
];

export const ACCOUNTS = [
  { id: 1, username: 'guest-view', displayName: '来访观察员', role: 'visitor', zoneId: null },
  { id: 2, username: 'vol-lin', displayName: '林岚', role: 'volunteer', zoneId: null },
  { id: 3, username: 'vol-zhou', displayName: '周野', role: 'volunteer', zoneId: null },
  { id: 4, username: 'vol-xu', displayName: '许禾', role: 'volunteer', zoneId: null },
  { id: 5, username: 'coord-east', displayName: '沈砚', role: 'coordinator', zoneId: 1 },
  { id: 6, username: 'coord-bay', displayName: '江澄', role: 'coordinator', zoneId: 2 },
  { id: 7, username: 'coord-valley', displayName: '穆青', role: 'coordinator', zoneId: 3 },
  { id: 8, username: 'coord-campus', displayName: '顾棠', role: 'coordinator', zoneId: 4 }
];

export const SEASONS = [
  { id: 1, year: 2024, name: '2024 繁殖季', startsOn: '2024-05-01', endsOn: '2024-08-31', isCurrent: 0 },
  { id: 2, year: 2025, name: '2025 繁殖季', startsOn: '2025-05-01', endsOn: '2025-08-31', isCurrent: 0 },
  { id: 3, year: 2026, name: '2026 繁殖季', startsOn: '2026-05-01', endsOn: '2026-08-31', isCurrent: 1 }
];

export function hashPassword(username, password) {
  return crypto.scryptSync(password, 'yanxia:' + username, 16).toString('hex');
}

function pad2(n) { return String(n).padStart(2, '0'); }
function pad3(n) { return String(n).padStart(3, '0'); }
function round1(n) { return Math.round(n * 10) / 10; }

const NOTES = [
  '巡护记录完整，成鸟多次进巢。',
  '巢箱内干净，未见异常。',
  '雨季时段观察到成鸟滞留。',
  '雏鸟成长良好，离巢集中。',
  '周边树木遮阴，记录时段较晚。'
];
const VOLUNTEER_NAMES = ['林岚', '周野', '许禾'];

export function buildBoxes() {
  const boxes = [];
  const boxCountPerZone = 55;
  for (let i = 1; i <= 220; i++) {
    const zoneIndex = Math.floor((i - 1) / boxCountPerZone);
    const zone = ZONES[zoneIndex];
    const j = ((i - 1) % boxCountPerZone) + 1;
    const col = (j - 1) % 11;
    const row = Math.floor((j - 1) / 11);
    const mapX = round1(zone.center[0] + (col - 5) * 3.6 + (row % 2) * 1.2);
    const mapY = round1(zone.center[1] + (row - 2) * 4.2 + (col % 2) * 0.8);
    boxes.push({
      id: i,
      code: 'YX-' + pad3(i),
      name: zone.name + '·' + pad2(j) + '号巢箱',
      zoneId: zone.id,
      habitat: zone.habitats[(j - 1 + zone.id) % 2],
      mapX,
      mapY,
      installedYear: 2019 + ((i * 3) % 6)
    });
  }
  return boxes;
}

export function buildStates(boxes) {
  const states = [];
  for (const box of boxes) {
    for (const season of SEASONS) {
      let occupancy;
      if (season.isCurrent) {
        occupancy = (box.id % 5 === 0 || box.id % 13 === 0) ? 'vacant' : 'occupied';
      } else {
        occupancy = (box.id + season.id) % 4 === 0 ? 'vacant' : 'occupied';
      }
      states.push({ seasonId: season.id, boxId: box.id, occupancy });
    }
  }
  return states;
}

export function buildHistory() {
  const records = [];
  for (const season of SEASONS) {
    if (season.isCurrent) continue;
    const k = season.id - 1;
    for (let i = 1; i <= 220; i++) {
      if ((i + k) % 3 === 0 || i % 13 === 0) continue;
      const adultCount = 1 + ((i + k) % 3);
      const eggCount = adultCount * 2 + (((i * 2) + k) % 3);
      const chickCount = Math.max(0, eggCount - ((i + k * 3) % 3));
      const outcome = chickCount >= 4 ? '成功出飞' : (chickCount > 0 ? '部分出飞' : '弃巢');
      records.push({
        seasonId: season.id,
        boxId: i,
        adultCount,
        eggCount,
        chickCount,
        outcome,
        note: NOTES[(i + k) % NOTES.length],
        recordedBy: VOLUNTEER_NAMES[(i + k) % VOLUNTEER_NAMES.length],
        recordedOn: season.year + '-' + pad2(5 + (i % 3)) + '-' + pad2(3 + (i % 25))
      });
    }
  }
  return records;
}

export function seedDatabase(db) {
  const boxes = buildBoxes();
  const states = buildStates(boxes);
  const history = buildHistory();
  const hasClaims = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='claims'").get();
  const hasObs = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='observations'").get();

  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec('DELETE FROM sessions');
    if (hasObs) db.exec('DELETE FROM observations');
    if (hasClaims) db.exec('DELETE FROM claims');
    db.exec('DELETE FROM season_records');
    db.exec('DELETE FROM season_states');
    db.exec('DELETE FROM boxes');
    db.exec('DELETE FROM users');
    db.exec('DELETE FROM zones');
    db.exec('DELETE FROM seasons');
    const seq = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='sqlite_sequence'").get();
    if (seq) db.exec("DELETE FROM sqlite_sequence WHERE name IN ('claims', 'observations')");

    const insZone = db.prepare('INSERT INTO zones (id, code, name, city) VALUES (?, ?, ?, ?)');
    for (const z of ZONES) insZone.run(z.id, z.code, z.name, z.city);

    const insSeason = db.prepare('INSERT INTO seasons (id, year, name, starts_on, ends_on, is_current) VALUES (?, ?, ?, ?, ?, ?)');
    for (const s of SEASONS) insSeason.run(s.id, s.year, s.name, s.startsOn, s.endsOn, s.isCurrent);

    const insUser = db.prepare('INSERT INTO users (id, username, display_name, role, zone_id, password_hash) VALUES (?, ?, ?, ?, ?, ?)');
    for (const a of ACCOUNTS) insUser.run(a.id, a.username, a.displayName, a.role, a.zoneId, hashPassword(a.username, DEMO_PASSWORD));

    const insBox = db.prepare('INSERT INTO boxes (id, code, name, zone_id, habitat, map_x, map_y, installed_year) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    for (const b of boxes) insBox.run(b.id, b.code, b.name, b.zoneId, b.habitat, b.mapX, b.mapY, b.installedYear);

    const insState = db.prepare('INSERT INTO season_states (season_id, box_id, occupancy) VALUES (?, ?, ?)');
    for (const s of states) insState.run(s.seasonId, s.boxId, s.occupancy);

    const insRecord = db.prepare('INSERT INTO season_records (season_id, box_id, adult_count, egg_count, chick_count, outcome, note, recorded_by, recorded_on) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const r of history) insRecord.run(r.seasonId, r.boxId, r.adultCount, r.eggCount, r.chickCount, r.outcome, r.note, r.recordedBy, r.recordedOn);

    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (ignored) { /* 保留原始错误 */ }
    throw err;
  }
  return { boxes, states, history };
}

export function snapshotDigest(db) {
  const tables = ['zones', 'seasons', 'users', 'boxes', 'season_states', 'season_records'];
  const dump = {};
  for (const table of tables) {
    const order = table === 'season_states' ? 'season_id, box_id' : 'id';
    dump[table] = db.prepare('SELECT * FROM ' + table + ' ORDER BY ' + order).all();
  }
  const hash = crypto.createHash('sha256');
  hash.update(JSON.stringify(dump));
  const counts = {};
  for (const table of ['zones', 'users', 'boxes', 'seasons', 'season_states', 'season_records', 'claims', 'observations']) {
    const exists = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table);
    counts[table] = exists ? db.prepare('SELECT COUNT(*) AS c FROM ' + table).get().c : 0;
  }
  return { digest: hash.digest('hex'), counts };
}
