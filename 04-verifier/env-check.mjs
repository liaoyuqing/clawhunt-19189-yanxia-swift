// 环境与种子复现检查：Node 版本、SQLite 可用、锁文件存在、重复装载摘要一致。
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const problems = [];

const nodeVersion = process.versions.node;
const parts = nodeVersion.split('.').map(Number);
if (!(parts[0] > 22 || (parts[0] === 22 && parts[1] >= 5))) problems.push('需要 Node 22.5 及以上，当前 ' + nodeVersion);
let sqliteOk = false;
try {
  const mod = await import('node:sqlite');
  sqliteOk = typeof mod.DatabaseSync === 'function';
} catch (err) { sqliteOk = false; }
if (!sqliteOk) problems.push('node:sqlite 不可用');

if (!fs.existsSync(path.join(ROOT, 'package-lock.json'))) problems.push('缺少 package-lock.json，无法 npm ci 复现');
for (const rel of ['02-start/package.json', '03-reference/package.json', '04-verifier/package.json']) {
  const file = path.join(ROOT, rel);
  if (!fs.existsSync(file)) { problems.push('缺少 ' + rel); continue; }
  const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const bucket of ['dependencies', 'devDependencies']) {
    for (const [name, range] of Object.entries(pkg[bucket] || {})) {
      if (/^[~^]/.test(range) || range === 'latest' || range === '*') problems.push(rel + ' 依赖 ' + name + ' 未锁定精确版本: ' + range);
    }
  }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yanxia-env-'));
function runSeed(relScript, dbFile) {
  const res = spawnSync(process.execPath, [path.join(ROOT, relScript)], {
    cwd: ROOT,
    env: { ...process.env, YANXIA_DB: dbFile, YANXIA_TODAY: '2026-06-15' },
    encoding: 'utf8',
    timeout: 60000
  });
  if (res.status !== 0) return { ok: false, error: String(res.stderr || res.stdout || '').slice(0, 500) };
  const digest = (/SEED_DIGEST ([0-9a-f]{64})/.exec(res.stdout) || [])[1];
  const countsLine = (/SEED_COUNTS (\{[^\n]+\})/.exec(res.stdout) || [])[1];
  let counts = null;
  try { counts = countsLine ? JSON.parse(countsLine) : null; } catch (ignored) { counts = null; }
  return { ok: !!digest, digest, counts };
}

const startDb = path.join(tmp, 'start.sqlite');
const refDb = path.join(tmp, 'reference.sqlite');
const results = [];
results.push({ name: '02-start 第一次装载', ...runSeed('02-start/scripts/seed.mjs', startDb) });
results.push({ name: '02-start 重复装载同一文件', ...runSeed('02-start/scripts/seed.mjs', startDb) });
results.push({ name: '03-reference 装载', ...runSeed('03-reference/scripts/seed.mjs', refDb) });
fs.rmSync(tmp, { recursive: true, force: true });

for (const r of results) {
  if (!r.ok) problems.push(r.name + ' 失败: ' + (r.error || '未输出摘要'));
  else console.log('SEED ' + r.name + ' counts=' + JSON.stringify(r.counts) + ' digest=' + r.digest);
}
if (results.every(r => r.ok)) {
  if (results[0].digest !== results[1].digest) problems.push('重复装载摘要不一致');
  if (results[0].digest !== results[2].digest) problems.push('初始与参考解种子摘要不一致');
}
const first = results[0].counts || {};
if (first.boxes !== 220 || first.zones !== 4 || first.season_records !== 272) problems.push('种子数量与预期不符: ' + JSON.stringify(first));

console.log('Node ' + nodeVersion + ' | node:sqlite ' + (sqliteOk ? '可用' : '不可用') + ' | 锁文件 ' + (fs.existsSync(path.join(ROOT, 'package-lock.json')) ? '存在' : '缺失'));
if (problems.length) {
  console.error('FAIL:');
  for (const p of problems) console.error(' - ' + p);
  process.exit(1);
}
console.log('PASS 环境可独立启动，重复装载得到同一组合成数据与同一摘要');
