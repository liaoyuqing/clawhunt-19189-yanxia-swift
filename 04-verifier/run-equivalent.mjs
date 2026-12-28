// 等价实现验证：同一套验收套件在 04-verifier/equivalents/alt 上也必须全部通过。
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const res = spawnSync(process.execPath, [path.join(HERE, 'run.mjs'), '--target', '04-verifier/equivalents/alt', '--suite', 'all', '--expect', 'pass'], {
  cwd: ROOT,
  env: process.env,
  stdio: 'inherit',
  timeout: 600000
});
process.exit(res.status === 0 ? 0 : (res.status || 1));
