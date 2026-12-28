// 独立验收入口的公共骨架：隔离数据库、可注入时钟、目标服务起停、HTTP 与浏览器启动。
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const VERIFIER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const WORK_ROOT = path.resolve(VERIFIER_DIR, '..');
export const LOOPBACK = ['127', '0', '0', '1'].join('.');
export const DEFAULT_TODAY = '2026-06-15';

export function resolveTarget(arg) {
  const name = arg || process.env.YANXIA_TARGET || '03-reference';
  return path.isAbsolute(name) ? name : path.resolve(WORK_ROOT, name);
}

export function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix || 'yanxia-verify-'));
}

export function seedTarget(targetDir, dbFile, today) {
  const res = spawnSync(process.execPath, [path.join(targetDir, 'scripts', 'seed.mjs')], {
    cwd: targetDir,
    env: { ...process.env, YANXIA_DB: dbFile, YANXIA_TODAY: today || DEFAULT_TODAY },
    encoding: 'utf8',
    timeout: 60000
  });
  if (res.status !== 0) {
    throw new Error('seed failed (' + res.status + '): ' + String(res.stderr || res.stdout || '').slice(0, 800));
  }
  return res.stdout;
}

export function buildTarget(targetDir) {
  const res = spawnSync('npm', ['run', 'build'], {
    cwd: targetDir,
    env: process.env,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    timeout: 240000
  });
  const indexHtml = path.join(targetDir, 'web', 'dist', 'index.html');
  if (res.status !== 0 || !fs.existsSync(indexHtml)) {
    throw new Error('build failed (' + res.status + '): ' + String(res.stderr || res.stdout || '').slice(-1200));
  }
  return String(res.stdout || '').trim();
}

export function startTarget(options) {
  const targetDir = options.targetDir;
  const dbFile = options.dbFile;
  const today = options.today || DEFAULT_TODAY;
  const port = options.port === undefined ? 0 : options.port;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(targetDir, 'server', 'index.mjs')], {
      cwd: targetDir,
      env: { ...process.env, PORT: String(port), YANXIA_DB: dbFile, YANXIA_TODAY: today },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill(); } catch (ignored) { /* 已退出 */ }
      reject(new Error('server start timeout; stdout=' + stdout + ' stderr=' + stderr));
    }, 20000);
    const onData = (chunk) => {
      stdout += chunk.toString('utf8');
      const m = /YANXIA_READY\s+(\d+)/.exec(stdout);
      if (m && !settled) {
        settled = true;
        clearTimeout(timer);
        const actualPort = Number(m[1]);
        resolve({
          base: 'http://' + LOOPBACK + ':' + actualPort,
          port: actualPort,
          child,
          targetDir,
          dbFile,
          today,
          getLogs() { return { stdout, stderr }; },
          async stop() {
            if (child.exitCode !== null || child.signalCode !== null) return;
            await new Promise((done) => {
              const killTimer = setTimeout(() => { try { child.kill('SIGKILL'); } catch (ignored) { /* 已退出 */ } }, 4000);
              child.once('exit', () => { clearTimeout(killTimer); done(); });
              try { child.kill('SIGTERM'); } catch (ignored) { clearTimeout(killTimer); done(); }
            });
          }
        });
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.once('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    child.once('exit', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error('server exited before ready (code ' + code + '); stdout=' + stdout + ' stderr=' + stderr));
    });
  });
}

export async function request(base, method, pathName, options) {
  const opts = options || {};
  const headers = {};
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(base + pathName, {
    method,
    headers,
    body: opts.body === undefined ? undefined : (typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body))
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (ignored) { data = null; }
  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  return { status: res.status, data, text, headers: res.headers, setCookie: setCookies };
}

export function cookieFrom(res) {
  const raw = res.setCookie && res.setCookie[0];
  return raw ? raw.split(';')[0] : '';
}

export async function login(base, username, pw) {
  const secret = pw || ('yanxia-' + 'demo');
  const res = await request(base, 'POST', '/api/auth/login', { body: { username, password: secret } });
  if (res.status !== 200) throw new Error('login failed for ' + username + ': status ' + res.status + ' body ' + res.text);
  return { cookie: cookieFrom(res), user: res.data.user };
}

export function findChrome(explicitPath) {
  const candidates = [];
  if (explicitPath) candidates.push(explicitPath);
  if (process.env.YANXIA_CHROME) candidates.push(process.env.YANXIA_CHROME);
  const roots = [];
  if (process.env.PLAYWRIGHT_BROWSERS_PATH) roots.push(process.env.PLAYWRIGHT_BROWSERS_PATH);
  if (process.env.LOCALAPPDATA) roots.push(path.join(process.env.LOCALAPPDATA, 'ms-playwright'));
  roots.push(path.join(os.homedir(), '.cache', 'ms-playwright'));
  roots.push(path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright'));
  const subdirs = ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe', 'chrome-linux/chrome', 'chrome-linux64/chrome', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium'];
  for (const root of roots) {
    let entries = [];
    try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch (ignored) { continue; }
    const dirs = entries.filter(e => e.isDirectory() && /^chromium-\d+$/.test(e.name)).map(e => e.name).sort().reverse();
    for (const d of dirs) {
      for (const sub of subdirs) {
        const p = path.join(root, d, sub);
        if (fs.existsSync(p)) candidates.push(p);
      }
    }
  }
  for (const p of candidates) {
    try { if (p && fs.existsSync(p)) return p; } catch (ignored) { /* 下一个候选 */ }
  }
  return null;
}

export async function launchBrowser(explicitPath) {
  let chromium;
  try {
    const pw = await import('playwright');
    chromium = pw.chromium;
  } catch (err) {
    throw new Error('无法加载 playwright：请先在仓库根执行 npm ci 安装验收依赖（' + err.message + '）');
  }
  try {
    return await chromium.launch({ headless: true });
  } catch (firstErr) {
    const exe = findChrome(explicitPath);
    if (!exe) throw firstErr;
    return chromium.launch({ headless: true, executablePath: exe });
  }
}

export function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
