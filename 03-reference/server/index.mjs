// 服务入口：按环境变量打开数据库、监听端口并打印实际端口。
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from './db.mjs';
import { createApp } from './app.mjs';
import { getToday } from './clock.mjs';

const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const db = openDatabase();
const app = createApp({ db, today: () => getToday(), webDist: path.join(PKG_ROOT, 'web', 'dist') });
const rawPort = process.env.PORT;
const parsed = rawPort === undefined || rawPort === '' ? 4317 : Number(rawPort);
const port = Number.isInteger(parsed) && parsed >= 0 ? parsed : 4317;
const server = app.listen(port, () => {
  console.log('YANXIA_READY ' + server.address().port);
});
function shutdown() {
  server.close(() => {
    try { db.close(); } catch (ignored) { /* 关闭时的清理失败不阻塞退出 */ }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
