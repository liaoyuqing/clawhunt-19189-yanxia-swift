// Express 应用装配：会话、计数、公开路由、工作流路由、静态前端与统一错误。
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { ApiError } from './http.mjs';
import { registerPublicRoutes } from './routes-public.mjs';
import { registerWorkflowRoutes } from './workflow.mjs';

export function createApp(options) {
  const db = options.db;
  const todayFn = options.today;
  const webDist = options.webDist;
  const app = express();
  app.disable('x-powered-by');

  let queryCount = 0;
  const countingDb = {
    prepare(sql) { queryCount += 1; return db.prepare(sql); },
    exec(sql) {
      const head = String(sql).trim().slice(0, 12).toUpperCase();
      if (!head.startsWith('PRAGMA') && !head.startsWith('BEGIN') && !head.startsWith('COMMIT') && !head.startsWith('ROLLBACK')) queryCount += 1;
      return db.exec(sql);
    }
  };

  app.use(express.json({ limit: '64kb' }));
  app.use((req, res, next) => {
    queryCount = 0;
    const originalJson = res.json.bind(res);
    res.json = (payload) => {
      res.setHeader('X-Yanxia-Queries', String(queryCount));
      return originalJson(payload);
    };
    const header = req.headers.cookie || '';
    const match = /(?:^|;\s*)yx_sid=([^;]*)/.exec(header);
    req.user = null;
    if (match && match[1]) {
      req.user = countingDb.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?').get(decodeURIComponent(match[1])) || null;
    }
    next();
  });

  const router = express.Router();
  registerPublicRoutes(router, countingDb, { today: todayFn });
  registerWorkflowRoutes(router, countingDb, { today: todayFn });
  app.use('/api', router);

  app.use('/api', (req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: '接口不存在' } });
  });

  if (webDist) {
    app.use(express.static(webDist));
    app.get(/^(?!\/api(?:\/|$)).*/, (req, res, next) => {
      const index = path.join(webDist, 'index.html');
      if (fs.existsSync(index)) res.sendFile(index); else next();
    });
  }

  app.use((req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: '资源不存在' } });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof ApiError) {
      res.setHeader('X-Yanxia-Queries', String(queryCount));
      return res.status(err.status).json({ error: { code: err.code, message: err.message } });
    }
    if (err && err.type === 'entity.parse.failed') {
      res.setHeader('X-Yanxia-Queries', String(queryCount));
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: '请求体不是合法 JSON' } });
    }
    if (err && err.type === 'entity.too.large') {
      res.setHeader('X-Yanxia-Queries', String(queryCount));
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: '请求体过大' } });
    }
    console.error('未处理的服务错误: ' + (err && err.stack ? err.stack : err));
    res.setHeader('X-Yanxia-Queries', String(queryCount));
    res.status(500).json({ error: { code: 'INTERNAL', message: '服务内部错误' } });
  });

  return app;
}
