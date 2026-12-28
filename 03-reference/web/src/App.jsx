import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { api } from './api.js';
import { SwiftMark } from './SwiftMark.jsx';
import { NestSchematic } from './NestSchematic.jsx';
import { ClaimPanel } from './ClaimPanel.jsx';
import { ObservationCard } from './ObservationCard.jsx';

const OCC_TEXT = { occupied: '已占巢', vacant: '空置' };
const ROLE_TEXT = { visitor: '访客', volunteer: '志愿者', coordinator: '协调员' };
const CLAIM_PILL = { pending: '认领待审', approved: '已认领' };
const INITIAL = {
  meta: null,
  user: null,
  filters: { zone: 'all', occupancy: 'all' },
  boxes: [],
  progress: null,
  selectedId: null,
  detail: null,
  error: ''
};

function reducer(state, action) {
  switch (action.type) {
    case 'boot': return { ...state, meta: action.payload.meta, user: action.payload.user };
    case 'user': return { ...state, user: action.payload.user };
    case 'filters': return { ...state, filters: action.payload };
    case 'boxes': return { ...state, boxes: action.payload };
    case 'progress': return { ...state, progress: action.payload };
    case 'selected': return { ...state, selectedId: action.payload };
    case 'detail': return { ...state, detail: action.payload };
    case 'error': return { ...state, error: action.payload };
    default: return state;
  }
}

export default function App() {
  const [state, dispatch] = useReducer(reducer, INITIAL);
  const stateRef = useRef(state);
  stateRef.current = state;
  const [loginName, setLoginName] = useState('');
  const [loginPw, setLoginPw] = useState('');
  const filters = state.filters;
  const selectedId = state.selectedId;
  const meta = state.meta;
  const user = state.user;
  const boxes = state.boxes;
  const progress = state.progress;
  const detail = state.detail;
  const error = state.error;

  const loadBoxes = useCallback(async (f) => {
    const qs = new URLSearchParams();
    if (f.zone !== 'all') qs.set('zone', f.zone);
    if (f.occupancy !== 'all') qs.set('occupancy', f.occupancy);
    const suffix = qs.toString() ? '?' + qs.toString() : '';
    const data = await api('/api/boxes' + suffix);
    dispatch({ type: 'boxes', payload: data.boxes });
  }, []);

  const loadProgress = useCallback(async () => {
    const data = await api('/api/progress');
    dispatch({ type: 'progress', payload: data });
  }, []);

  const loadDetail = useCallback(async (id) => {
    const data = await api('/api/boxes/' + id);
    dispatch({ type: 'detail', payload: data });
  }, []);

  const refreshAll = useCallback(async () => {
    const current = stateRef.current;
    try {
      const tasks = [loadBoxes(current.filters), loadProgress()];
      if (current.selectedId) tasks.push(loadDetail(current.selectedId));
      await Promise.all(tasks);
    } catch (e) {
      dispatch({ type: 'error', payload: e.message });
    }
  }, [loadBoxes, loadProgress, loadDetail]);

  useEffect(() => {
    let alive = true;
    Promise.all([api('/api/meta'), api('/api/me')])
      .then(([m, me]) => { if (alive) dispatch({ type: 'boot', payload: { meta: m, user: me.user } }); })
      .catch((e) => { if (alive) dispatch({ type: 'error', payload: e.message }); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    loadBoxes(filters).catch((e) => dispatch({ type: 'error', payload: e.message }));
  }, [filters, loadBoxes]);

  useEffect(() => {
    loadProgress().catch((e) => dispatch({ type: 'error', payload: e.message }));
  }, [loadProgress]);

  useEffect(() => {
    if (!selectedId) { dispatch({ type: 'detail', payload: null }); return; }
    loadDetail(selectedId).catch((e) => dispatch({ type: 'error', payload: e.message }));
  }, [selectedId, loadDetail]);

  const handleLogin = async (event) => {
    event.preventDefault();
    dispatch({ type: 'error', payload: '' });
    try {
      const data = await api('/api/auth/login', { method: 'POST', body: { username: loginName, password: loginPw } });
      dispatch({ type: 'user', payload: { user: data.user } });
      setLoginPw('');
      await refreshAll();
    } catch (e) { dispatch({ type: 'error', payload: e.message }); }
  };

  const handleLogout = async () => {
    try { await api('/api/auth/logout', { method: 'POST', body: {} }); } catch (ignored) { /* 清理本地显示 */ }
    dispatch({ type: 'user', payload: { user: null } });
    await refreshAll();
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <SwiftMark />
          <div>
            <h1>檐下 · 城市雨燕巢箱观测站</h1>
            <p>繁殖季认领、巡护观测与片区复核</p>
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
                    <span>巢箱 {z.boxCount} · 已占巢 {z.occupiedCount} · 空置 {z.vacantCount} · 待审 {z.pendingClaims} · 已批准 {z.approvedClaims} · 待核验 {z.submittedObservations} · 已核验 {z.verifiedObservations} · 已退回 {z.returnedObservations}</span>
                  </li>
                ))}
              </ul>
              <p className="muted">合计：巢箱 {progress.totals.boxCount} · 已批准 {progress.totals.approvedClaims} · 待核验 {progress.totals.submittedObservations} · 已核验 {progress.totals.verifiedObservations}</p>
            </>
          ) : <p className="muted">正在读取进度…</p>}
          <div className="filters">
            <label>片区
              <select aria-label="片区" value={filters.zone} onChange={(e) => dispatch({ type: 'filters', payload: { ...filters, zone: e.target.value } })}>
                <option value="all">全部片区</option>
                {(meta ? meta.zones : []).map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
              </select>
            </label>
            <label>占巢状态
              <select aria-label="占巢状态" value={filters.occupancy} onChange={(e) => dispatch({ type: 'filters', payload: { ...filters, occupancy: e.target.value } })}>
                <option value="all">全部</option>
                <option value="occupied">已占巢</option>
                <option value="vacant">空置</option>
              </select>
            </label>
          </div>
          <p className="login-hint">合成演示账号：志愿者 vol-lin / vol-zhou，协调员 coord-east / coord-bay / coord-valley / coord-campus，访客 guest-view，统一口令 yanxia-demo。数据均为程序生成的合成记录。</p>
        </aside>

        <main>
          <section className="panel" aria-label="巢箱列表">
            <h2>巢箱列表（共 {boxes.length} 个）</h2>
            <div className="box-grid">
              {boxes.map((b) => (
                <button key={b.id} type="button" className={'box-card' + (selectedId === b.id ? ' selected' : '')} onClick={() => dispatch({ type: 'selected', payload: b.id })}>
                  <span className="card-code">{b.code} · {b.habitat}</span>
                  <span className="card-name">{b.name}</span>
                  <span className="card-meta">
                    <span className={'pill ' + (b.occupancy === 'occupied' ? 'pill-occupied' : 'pill-vacant')}>{OCC_TEXT[b.occupancy]}</span>
                    <span className="pill">{b.zoneName}</span>
                    {CLAIM_PILL[b.claimState] ? <span className="pill pill-claim">{CLAIM_PILL[b.claimState]}</span> : null}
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
              <hr className="section-divider" />
              <ClaimPanel key={detail.box.id} detail={detail} user={user} today={meta ? meta.today : ''} onRefresh={refreshAll} />
              <hr className="section-divider" />
              <h3>观测记录</h3>
              {detail.observations.length === 0 ? <p className="muted">尚无观测记录。</p> : detail.observations.map((o) => (
                <ObservationCard key={o.id} obs={o} actions={detail.allowedActions.observation[o.id] || []} onRefresh={refreshAll} />
              ))}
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
          ) : <p className="muted" style={{ marginTop: '16px' }}>从上方列表选择一个巢箱查看示意图、认领与往季档案。</p>}
        </main>
      </div>

      <footer className="app-footer">檐下观测站 · 合成数据演练环境 · 参考解：认领审批、观测草稿/提交/退回/核验、版本冲突提示与权限联动</footer>
    </div>
  );
}
