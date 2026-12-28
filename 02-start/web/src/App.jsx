import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import { SwiftMark } from './SwiftMark.jsx';
import { NestSchematic } from './NestSchematic.jsx';

const OCC_TEXT = { occupied: '已占巢', vacant: '空置' };
const ROLE_TEXT = { visitor: '访客', volunteer: '志愿者', coordinator: '协调员' };

export default function App() {
  const [meta, setMeta] = useState(null);
  const [user, setUser] = useState(null);
  const [filters, setFilters] = useState({ zone: 'all', occupancy: 'all' });
  const [boxes, setBoxes] = useState([]);
  const [progress, setProgress] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');
  const [loginName, setLoginName] = useState('');
  const [loginPw, setLoginPw] = useState('');

  useEffect(() => {
    let alive = true;
    Promise.all([api('/api/meta'), api('/api/me')])
      .then(([m, me]) => { if (alive) { setMeta(m); setUser(me.user); } })
      .catch((e) => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const qs = new URLSearchParams();
    if (filters.zone !== 'all') qs.set('zone', filters.zone);
    if (filters.occupancy !== 'all') qs.set('occupancy', filters.occupancy);
    const suffix = qs.toString() ? '?' + qs.toString() : '';
    api('/api/boxes' + suffix).then((data) => setBoxes(data.boxes)).catch((e) => setError(e.message));
  }, [filters]);

  useEffect(() => {
    api('/api/progress').then(setProgress).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!selectedId) { setDetail(null); return; }
    api('/api/boxes/' + selectedId).then(setDetail).catch((e) => setError(e.message));
  }, [selectedId]);

  const handleLogin = useCallback(async (event) => {
    event.preventDefault();
    setError('');
    try {
      const data = await api('/api/auth/login', { method: 'POST', body: { username: loginName, password: loginPw } });
      setUser(data.user);
      setLoginPw('');
    } catch (e) { setError(e.message); }
  }, [loginName, loginPw]);

  const handleLogout = useCallback(async () => {
    try { await api('/api/auth/logout', { method: 'POST', body: {} }); } catch (ignored) { /* 清除本地显示 */ }
    setUser(null);
  }, []);

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <SwiftMark />
          <div>
            <h1>檐下 · 城市雨燕巢箱观测站</h1>
            <p>认领、巡护与往季档案（初始版本：仅浏览与档案）</p>
          </div>
        </div>
        <div className="user-area">
          {user ? (
            <>
              <span className="user-name">{user.displayName}（{ROLE_TEXT[user.role] || user.role}）</span>
              <button type="button" className="btn btn-ghost btn-small" onClick={handleLogout}>退出登录</button>
            </>
          ) : (
            <form className="header-form" onSubmit={handleLogin}>
              <label>账号<input value={loginName} onChange={(e) => setLoginName(e.target.value)} name="username" autoComplete="username" /></label>
              <label>口令<input type="password" value={loginPw} onChange={(e) => setLoginPw(e.target.value)} name="password" autoComplete="current-password" /></label>
              <button type="submit" className="btn btn-primary btn-small">登录</button>
            </form>
          )}
        </div>
      </header>

      {error ? <div className="alert" role="alert">{error}</div> : null}

      <div className="layout">
        <aside className="panel" aria-label="公共进度与筛选">
          <h2>公共进度</h2>
          {progress ? (
            <>
              <ul className="progress-list">
                {progress.zones.map((z) => (
                  <li key={z.zoneId} aria-label={'片区进度 ' + z.zoneName}>
                    <strong>{z.zoneName}</strong>
                    <span>巢箱 {z.boxCount} · 已占巢 {z.occupiedCount} · 空置 {z.vacantCount}</span>
                  </li>
                ))}
              </ul>
              <p className="muted">合计：巢箱 {progress.totals.boxCount} · 已占巢 {progress.totals.occupiedCount} · 空置 {progress.totals.vacantCount}</p>
            </>
          ) : <p className="muted">正在读取进度…</p>}
          <div className="filters">
            <label>片区
              <select aria-label="片区" value={filters.zone} onChange={(e) => setFilters({ ...filters, zone: e.target.value })}>
                <option value="all">全部片区</option>
                {(meta ? meta.zones : []).map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
              </select>
            </label>
            <label>占巢状态
              <select aria-label="占巢状态" value={filters.occupancy} onChange={(e) => setFilters({ ...filters, occupancy: e.target.value })}>
                <option value="all">全部</option>
                <option value="occupied">已占巢</option>
                <option value="vacant">空置</option>
              </select>
            </label>
          </div>
          <p className="login-hint">合成演示账号：志愿者 vol-lin / vol-zhou，协调员 coord-east 等，口令 yanxia-demo。数据均为程序生成的合成记录。</p>
        </aside>

        <main>
          <section className="panel" aria-label="巢箱列表">
            <h2>巢箱列表（共 {boxes.length} 个）</h2>
            <div className="box-grid">
              {boxes.map((b) => (
                <button key={b.id} type="button" className={'box-card' + (selectedId === b.id ? ' selected' : '')} onClick={() => setSelectedId(b.id)}>
                  <span className="card-code">{b.code} · {b.habitat}</span>
                  <span className="card-name">{b.name}</span>
                  <span className="card-meta">
                    <span className={'pill ' + (b.occupancy === 'occupied' ? 'pill-occupied' : 'pill-vacant')}>{OCC_TEXT[b.occupancy]}</span>
                    <span className="pill">{b.zoneName}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>

          {detail ? (
            <section className="panel" aria-label="巢箱详情" style={{ marginTop: '18px' }}>
              <div className="detail-head">
                <div>
                  <h2>{detail.box.code} {detail.box.name}</h2>
                  <p className="detail-sub">{detail.box.zoneName} · {detail.box.habitat} · {detail.season.name}</p>
                </div>
                <span className={'pill ' + (detail.occupancy === 'occupied' ? 'pill-occupied' : 'pill-vacant')}>本季{OCC_TEXT[detail.occupancy]}</span>
              </div>
              <div className="detail-top" style={{ marginTop: '14px' }}>
                <NestSchematic occupancy={detail.occupancy} />
                <dl className="meta-grid">
                  <div><dt>巢箱编号</dt><dd>{detail.box.code}</dd></div>
                  <div><dt>片区</dt><dd>{detail.box.zoneName}</dd></div>
                  <div><dt>生境</dt><dd>{detail.box.habitat}</dd></div>
                  <div><dt>安装年份</dt><dd>{detail.box.installedYear}</dd></div>
                  <div><dt>本季占巢</dt><dd>{OCC_TEXT[detail.occupancy]}</dd></div>
                </dl>
              </div>
              <h3>往季档案</h3>
              {detail.history.length === 0 ? <p className="muted">暂无往季记录。</p> : (
                <ul className="history-list">
                  {detail.history.map((h, index) => (
                    <li key={detail.box.id + '-' + h.seasonYear + '-' + index}>
                      <span className="history-year">{h.seasonYear} 繁殖季</span>
                      <span>成鸟 {h.adultCount} · 卵 {h.eggCount} · 雏鸟 {h.chickCount} · {h.outcome}</span>
                      <span className="muted">（{h.recordedOn}，{h.recordedBy}）</span>
                      <div className="obs-note">{h.note}</div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : <p className="muted" style={{ marginTop: '16px' }}>从上方列表选择一个巢箱查看示意图与往季档案。</p>}
        </main>
      </div>

      <footer className="app-footer">檐下观测站 · 合成数据演练环境 · 初始功能：登录、卡片与示意图、片区/占巢筛选、详情与往季档案</footer>
    </div>
  );
}
