// 服务端时钟：所有日期规则只认这里返回的“今天”。
// 默认锁定在演示日期，便于稳定复现；验收可用环境变量 YANXIA_TODAY 注入。
export const DEMO_TODAY = '2026-06-15';

export function isValidDateText(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + 'T00:00:00Z');
  if (Number.isNaN(d.getTime())) return false;
  return d.toISOString().slice(0, 10) === value;
}

export function getToday(env) {
  const source = env || process.env;
  const injected = source.YANXIA_TODAY;
  if (isValidDateText(injected)) return injected;
  return DEMO_TODAY;
}

export function charLength(text) {
  return Array.from(String(text)).length;
}
