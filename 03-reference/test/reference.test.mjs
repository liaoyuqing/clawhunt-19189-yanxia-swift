// 参考解包级自检：种子确定性与时钟注入。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, SCHEMA } from '../server/db.mjs';
import { seedDatabase, snapshotDigest } from '../server/seed-data.mjs';
import { getToday, isValidDateText, DEMO_TODAY } from '../server/clock.mjs';

test('同一份合成数据重复装载摘要一致', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yanxia-reference-'));
  try {
    const a = openDatabase(path.join(tmp, 'a.sqlite'));
    const b = openDatabase(path.join(tmp, 'b.sqlite'));
    seedDatabase(a);
    const digestA = snapshotDigest(a);
    seedDatabase(a);
    const digestA2 = snapshotDigest(a);
    seedDatabase(b);
    const digestB = snapshotDigest(b);
    assert.equal(digestA.digest, digestA2.digest);
    assert.equal(digestA.digest, digestB.digest);
    assert.equal(digestA.counts.boxes, 220);
    assert.equal(digestA.counts.season_records, 272);
    assert.equal(digestA.counts.claims, 0);
    assert.equal(digestA.counts.observations, 0);
    a.close();
    b.close();
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('时钟只认 YANXIA_TODAY 注入或演示日期', () => {
  assert.equal(getToday({}), DEMO_TODAY);
  assert.equal(getToday({ YANXIA_TODAY: '2026-06-20' }), '2026-06-20');
  assert.equal(getToday({ YANXIA_TODAY: '2026-02-30' }), DEMO_TODAY);
  assert.equal(getToday({ YANXIA_TODAY: 'not-a-date' }), DEMO_TODAY);
  assert.equal(isValidDateText('2026-06-15'), true);
  assert.equal(isValidDateText('2026-02-30'), false);
});

test('参考解模式包含认领与观测唯一索引', () => {
  assert.match(SCHEMA, /ux_claims_active[^;]*WHERE status IN/);
  assert.match(SCHEMA, /ux_observations_claim_date/);
  assert.match(SCHEMA, /CHECK \(status IN \('draft', 'submitted', 'verified', 'returned'\)\)/);
});
