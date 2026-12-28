// 变异体验证：逐个复制参考解并注入缺陷，运行 API 验收套件，必须全部被捕获（退出码非 0）。
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MUTANTS } from './mutants/definitions.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const REFERENCE = path.join(ROOT, '03-reference');
const WORK = path.join(HERE, '.work', 'mutants');

fs.rmSync(WORK, { recursive: true, force: true });
fs.mkdirSync(WORK, { recursive: true });

const TEXT_FILE = /\.(mjs|cjs|js|jsx|json|md|txt|sql|html|css)$/i;

// Windows 默认 core.autocrlf=true 的 clone 会把源码检出为 CRLF；复制参考解后统一把文本源码归一为 LF，
// 让变异体注入与断言结果与检出换行无关（仓库同时用 .gitattributes 固定检出为 LF）。
function normalizeTextTree(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (ent.name === 'node_modules' || ent.name === '.git') continue;
      normalizeTextTree(abs);
    } else if (ent.isFile() && TEXT_FILE.test(ent.name)) {
      const raw = fs.readFileSync(abs, 'utf8');
      if (raw.indexOf('\r\n') !== -1) fs.writeFileSync(abs, raw.replace(/\r\n/g, '\n'), 'utf8');
    }
  }
}

function copyReference(dest) {
  fs.cpSync(REFERENCE, dest, {
    recursive: true,
    filter(src) {
      const rel = path.relative(REFERENCE, src);
      if (!rel) return true;
      const top = rel.split(path.sep)[0];
      return !['node_modules', 'data', 'dist', 'test', 'web', '.git'].includes(top);
    }
  });
  normalizeTextTree(dest);
}

let survived = 0;
let broken = 0;
const summary = [];
for (const mutant of MUTANTS) {
  const dir = path.join(WORK, mutant.id);
  copyReference(dir);
  try {
    mutant.apply(dir);
  } catch (err) {
    broken += 1;
    console.error('MUTANT ' + mutant.id + ' PATCH_ERROR ' + err.message);
    summary.push({ id: mutant.id, title: mutant.title, outcome: 'patch-error', detail: err.message });
    continue;
  }
  const res = spawnSync(process.execPath, ['--test', '--test-reporter=spec', path.join(HERE, 'api', 'workflow.test.mjs')], {
    cwd: HERE,
    env: { ...process.env, YANXIA_TARGET: dir },
    encoding: 'utf8',
    timeout: 300000
  });
  const output = String(res.stdout || '') + '\n' + String(res.stderr || '');
  const failedNames = [];
  for (const line of output.split(/\r?\n/)) {
    const m = /^✖ (.+?) \(\d+(?:\.\d+)?m?s\)$/.exec(line.trim());
    if (m && failedNames.indexOf(m[1]) === -1) failedNames.push(m[1]);
  }
  const caught = res.status !== 0 && failedNames.length > 0;
  if (caught) {
    console.log('MUTANT ' + mutant.id + ' CAUGHT | ' + mutant.title + ' | failedTests=' + failedNames.length + ' | ' + failedNames.join('；'));
  } else if (res.status !== 0) {
    broken += 1;
    console.error('MUTANT ' + mutant.id + ' RUNTIME_ERROR (不是断言失败) exit=' + res.status + ' :: ' + output.slice(-600));
  } else {
    survived += 1;
    console.error('MUTANT ' + mutant.id + ' SURVIVED | ' + mutant.title + ' | API 套件竟然通过');
  }
  summary.push({ id: mutant.id, title: mutant.title, outcome: caught ? 'caught' : (res.status !== 0 ? 'runtime-error' : 'survived'), failedTests: failedNames });
}

fs.rmSync(WORK, { recursive: true, force: true });
console.log('MUTANTS total=' + MUTANTS.length + ' caught=' + (MUTANTS.length - survived - broken) + ' survived=' + survived + ' broken=' + broken);
if (survived || broken) process.exit(1);
process.exit(0);
