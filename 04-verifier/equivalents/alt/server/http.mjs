// 统一错误与请求校验工具。
export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export function requireUser(req) {
  if (!req.user) throw new ApiError(401, 'UNAUTHENTICATED', '请先登录');
  return req.user;
}

export function requireRole(user, role) {
  if (!user || user.role !== role) throw new ApiError(403, 'FORBIDDEN', '当前角色无权执行该操作');
  return user;
}

export function parseVersion(body) {
  const v = body ? body.expectedVersion : undefined;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'expectedVersion 须为不小于 1 的整数');
  }
  return v;
}

export function parseIdParam(raw) {
  const text = String(raw == null ? '' : raw);
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  if (!Number.isSafeInteger(n) || n < 1) return null;
  return n;
}

export function parseCookies(headerText) {
  const out = {};
  if (typeof headerText !== 'string' || !headerText) return out;
  for (const part of headerText.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

export function isUniqueViolation(err) {
  const msg = err && err.message ? String(err.message) : '';
  return /UNIQUE constraint failed/i.test(msg) || (err && err.errcode === 2067);
}
