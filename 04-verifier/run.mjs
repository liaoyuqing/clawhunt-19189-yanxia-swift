// 验收总入口：按目标工程与套件运行 node:test，并校验“应通过 / 应失败”的预期。
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

function parseArgs(argv) {
  const out = { target: '03-reference', suite: 'all', expect: 'pass', filter: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--target') out.target = argv[++i];
    else if (a === '--suite') out.suite = argv[++i];
    else if (a === '--expect') out.expect = argv[++i];
    else if (a === '--filter') out.filter = argv[++i];
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const targetDir = path.isAbsolute(args.target) ? args.target : path.resolve(ROOT, args.target);
if (!fs.existsSync(targetDir)) {
  console.error('目标工程不存在: ' + targetDir);
  process.exit(2);
}
const suiteFiles = {
  regression: ['regression/regression.test.mjs'],
  api: ['api/workflow.test.mjs'],
  ui: ['ui/flow.test.mjs'],
  feature: ['api/workflow.test.mjs', 'ui/flow.test.mjs'],
  all: ['regression/regression.test.mjs', 'api/workflow.test.mjs', 'ui/flow.test.mjs']
};
const files = suiteFiles[args.suite];
if (!files) {
  console.error('未知套件: ' + args.suite + '（可选 regression/api/ui/feature/all）');
  process.exit(2);
}
const chosen = args.filter ? files.filter(f => f.indexOf(args.filter) !== -1) : files;
if (chosen.length === 0) {
  console.error('过滤后没有套件文件: ' + args.filter);
  process.exit(2);
}

console.log('验收目标: ' + targetDir);
console.log('套件: ' + args.suite + ' | 预期: ' + args.expect + ' | 文件: ' + chosen.join(', '));
const res = spawnSync(process.execPath, ['--test', '--test-reporter=spec', ...chosen.map(f => path.join(HERE, f))], {
  cwd: HERE,
  env: { ...process.env, YANXIA_TARGET: targetDir },
  stdio: 'inherit',
  timeout: 600000
});
const passed = res.status === 0;
if (args.expect === 'fail') {
  if (!passed) {
    console.log('预期失败已满足：' + args.suite + ' 在 ' + path.basename(targetDir) + ' 上失败（退出码 ' + res.status + '）.');
    process.exit(0);
  }
  console.error('预期失败未满足：' + args.suite + ' 在 ' + path.basename(targetDir) + ' 上却通过了。');
  process.exit(1);
}
if (!passed) {
  console.error('套件未全部通过，退出码 ' + res.status);
  process.exit(res.status || 1);
}
console.log('套件全部通过：' + args.suite);
process.exit(0);
