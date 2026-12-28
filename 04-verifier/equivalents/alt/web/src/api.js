export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export async function api(path, options) {
  const opts = options || {};
  const init = { method: opts.method || 'GET', credentials: 'same-origin' };
  if (opts.body !== undefined) {
    init.headers = { 'Content-Type': 'application/json' };
    init.body = JSON.stringify(opts.body);
  }
  const res = await fetch(path, init);
  let data = null;
  try { data = await res.json(); } catch (ignored) { data = null; }
  if (!res.ok) {
    const info = data && data.error ? data.error : {};
    throw new ApiError(res.status, info.code || 'REQUEST_FAILED', info.message || '请求失败，请稍后重试');
  }
  return data;
}
