// 五区题包完整性检查：文件清单、任务说明要素、密钥与禁词卫生。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const problems = [];
function need(rel) {
  const file = path.join(ROOT, rel);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) problems.push('缺少文件: ' + rel);
  return file;
}

const required = [
  'README.md',
  'package-lock.json',
  '01-task/TASK.md',
  '02-start/package.json',
  '02-start/server/index.mjs',
  '02-start/server/app.mjs',
  '02-start/web/index.html',
  '02-start/web/src/App.jsx',
  '02-start/scripts/seed.mjs',
  '02-start/test/smoke.test.mjs',
  '03-reference/package.json',
  '03-reference/server/index.mjs',
  '03-reference/server/workflow.mjs',
  '03-reference/web/src/App.jsx',
  '03-reference/web/src/ClaimPanel.jsx',
  '03-reference/web/src/ObservationCard.jsx',
  '03-reference/scripts/seed.mjs',
  '03-reference/test/reference.test.mjs',
  '04-verifier/REVIEW.md',
  '04-verifier/run.mjs',
  '04-verifier/run-mutants.mjs',
  '04-verifier/run-equivalent.mjs',
  '04-verifier/regression/regression.test.mjs',
  '04-verifier/api/workflow.test.mjs',
  '04-verifier/ui/flow.test.mjs',
  '04-verifier/mutants/definitions.mjs',
  '04-verifier/equivalents/alt/package.json',
  '04-verifier/equivalents/alt/server/workflow.mjs',
  '04-verifier/equivalents/alt/web/src/App.jsx',
  '05-provenance/PROVENANCE.md',
  '05-provenance/THIRD-PARTY-NOTICES.md',
  '05-provenance/LICENSES/CODE-MIT.txt',
  '05-provenance/LICENSES/CONTENT-CC-BY-4.0.txt'
];
for (const rel of required) need(rel);

const taskFile = need('01-task/TASK.md');
if (fs.existsSync(taskFile)) {
  const task = fs.readFileSync(taskFile, 'utf8');
  const taskTerms = ['任务说明', '初始 workspace', '参考解', 'verifier', 'AC1', 'AC2', 'AC3', 'AC4', 'AC5', '正常案例', '失败案例'];
  for (const term of taskTerms) if (!task.includes(term)) problems.push('TASK.md 缺少要素: ' + term);
}

// 卫生扫描：密钥形态与交付禁词。禁词在脚本内以拼接构造，避免扫描器自身命中。
const SECRET_PATTERNS = [
  new RegExp('cp' + 'h_[A-Za-z0-9]{8,}'),
  new RegExp('gh' + 'p_[A-Za-z0-9]{20,}'),
  new RegExp('gh' + 'o_[A-Za-z0-9]{20,}'),
  new RegExp('Authori' + 'zation\\s*:\\s*Bearer'),
  new RegExp('-----BEGIN [A-Z ]*PRIVATE ' + 'KEY-----')
];
const BANNED_WORDS = ['local' + 'host', '127.' + '0.0.1', 'place' + 'holder', 'TO' + 'DO', 'XX' + 'X'];
const BANNED_CJK = ['占' + '位'];
const HEX40 = new RegExp('\\b[a-f0-9]{40}\\b', 'i');
const SKIP_DIRS = new Set(['node_modules', 'data', 'dist', '.git', '.work', '__pycache__', 'clean']);
const SKIP_ROOT_FILES = new Set(['REQUIREMENT.md', 'problem.json', 'session-id.txt', 'REVIEW.md', 'BLOCKER.md', 'HANDOFF.md']);
const scanned = [];
function walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.isDirectory()) {
      if (SKIP_DIRS.has(ent.name)) continue;
      walk(path.join(dir, ent.name));
    } else if (ent.isFile()) {
      const abs = path.join(dir, ent.name);
      const rel = path.relative(ROOT, abs).split(path.sep).join('/');
      if (SKIP_ROOT_FILES.has(rel) || /^REVIEW-ROUND-/.test(rel)) continue;
      if (/\.(png|jpe?g|webp|gif|woff2?|ico)$/i.test(rel) || rel.endsWith('sqlite') || rel === 'package-lock.json') continue;
      scanned.push(rel);
    }
  }
}
walk(ROOT);
for (const rel of scanned) {
  const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  if (rel === '04-verifier/package-check.mjs') {
    // 本文件含构造式扫描词，跳过自身扫描；字符串均为拼接，不含完整禁词字面量。
  }
  for (const re of SECRET_PATTERNS) if (re.test(text)) problems.push('疑似密钥形态: ' + rel + ' (' + re.source.slice(0, 12) + ')');
  const lower = text.toLowerCase();
  for (const word of BANNED_WORDS) {
    if (word.length <= 4) { if (new RegExp('\\b' + word.toLowerCase() + '\\b').test(lower)) problems.push('禁词 ' + word + ' 命中: ' + rel); }
    else if (lower.includes(word.toLowerCase())) problems.push('禁词 ' + word + ' 命中: ' + rel);
  }
  for (const word of BANNED_CJK) if (text.includes(word)) problems.push('禁词 ' + word + ' 命中: ' + rel);
  if (HEX40.test(text)) problems.push('疑似 40 位十六进制串: ' + rel);
}

const dirs = ['01-task', '02-start', '03-reference', '04-verifier', '05-provenance'];
console.log('五区: ' + dirs.map(d => d + (fs.existsSync(path.join(ROOT, d)) ? ' OK' : ' 缺')).join(' | '));
console.log('文件清单: ' + required.length + ' 项；扫描文本文件: ' + scanned.length + ' 个');
if (problems.length) {
  console.error('FAIL 共 ' + problems.length + ' 项:');
  for (const p of problems.slice(0, 30)) console.error(' - ' + p);
  process.exit(1);
}
console.log('PASS 五区题包完整，无密钥形态与交付禁词命中');
