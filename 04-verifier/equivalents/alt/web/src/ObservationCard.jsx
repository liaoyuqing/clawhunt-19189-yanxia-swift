import { useState } from 'react';
import { api } from './api.js';

const OBS_STATUS_TEXT = { draft: '草稿', submitted: '待核验', verified: '已核验', returned: '已退回' };

function toField(value) { return value === null || value === undefined ? '' : String(value); }
function numOrNull(text) {
  const trimmed = String(text == null ? '' : text).trim();
  return trimmed === '' ? null : Number(trimmed);
}

export function ObservationCard(props) {
  const obs = props.obs;
  const actions = props.actions || [];
  const onRefresh = props.onRefresh;
  const onOptimistic = props.onOptimistic || function () {};
  const canEdit = actions.indexOf('edit') !== -1;
  const canSubmit = actions.indexOf('submit') !== -1;
  const canVerify = actions.indexOf('verify') !== -1;
  const canReturn = actions.indexOf('return') !== -1;

  const [visitDate, setVisitDate] = useState(obs.visitDate);
  const [adult, setAdult] = useState(toField(obs.adultCount));
  const [egg, setEgg] = useState(toField(obs.eggCount));
  const [chick, setChick] = useState(toField(obs.chickCount));
  const [note, setNote] = useState(obs.note || '');
  const [returnNote, setReturnNote] = useState('');
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);

  const fail = async (e) => {
    const code = e && e.code;
    try { await onRefresh(); } catch (ignored) { /* 刷新失败时保留本地输入 */ }
    setError(e && e.message ? e.message : '操作失败');
    setConflict(code === 'VERSION_CONFLICT');
  };

  const body = () => ({
    expectedVersion: obs.version,
    visitDate,
    adultCount: numOrNull(adult),
    eggCount: numOrNull(egg),
    chickCount: numOrNull(chick),
    note
  });

  const handleSave = async () => {
    setError('');
    setConflict(false);
    try {
      onOptimistic({ type: 'observation', id: obs.id, changes: { visitDate, adultCount: numOrNull(adult), eggCount: numOrNull(egg), chickCount: numOrNull(chick), note: note ? note : null } });
      await api('/api/observations/' + obs.id, { method: 'PATCH', body: body() });
      await onRefresh();
    } catch (e) { await fail(e); }
  };

  const handleSubmit = async () => {
    setError('');
    setConflict(false);
    try {
      const saved = await api('/api/observations/' + obs.id, { method: 'PATCH', body: body() });
      onOptimistic({ type: 'observation', id: obs.id, changes: { status: 'submitted' } });
      await api('/api/observations/' + saved.observation.id + '/submit', { method: 'POST', body: { expectedVersion: saved.observation.version } });
      await onRefresh();
    } catch (e) { await fail(e); }
  };

  const handleVerify = async () => {
    setError('');
    setConflict(false);
    try {
      onOptimistic({ type: 'observation', id: obs.id, changes: { status: 'verified' } });
      await api('/api/observations/' + obs.id + '/verify', { method: 'POST', body: { expectedVersion: obs.version } });
      await onRefresh();
    } catch (e) { await fail(e); }
  };

  const handleReturn = async () => {
    setError('');
    setConflict(false);
    try {
      onOptimistic({ type: 'observation', id: obs.id, changes: { status: 'returned', returnNote: returnNote } });
      await api('/api/observations/' + obs.id + '/return', { method: 'POST', body: { expectedVersion: obs.version, note: returnNote } });
      await onRefresh();
    } catch (e) { await fail(e); }
  };

  const handleRefresh = async () => {
    try { await onRefresh(); } catch (ignored) { /* 交由父级错误提示 */ }
    setError('');
    setConflict(false);
  };

  return (
    <article className="obs-card" aria-label={'观测 ' + obs.visitDate}>
      <div className="obs-head">
        <span className="obs-date">观测日期 {obs.visitDate}</span>
        <span className="badge" data-status={obs.status}>{OBS_STATUS_TEXT[obs.status]}</span>
      </div>
      <p className="obs-metrics">成鸟 {obs.adultCount === null ? '—' : obs.adultCount} · 卵 {obs.eggCount === null ? '—' : obs.eggCount} · 雏鸟 {obs.chickCount === null ? '—' : obs.chickCount}</p>
      {obs.note ? <p className="obs-note">备注：{obs.note}</p> : null}
      {obs.returnNote ? <p className="obs-note">退回意见：{obs.returnNote}</p> : null}
      {obs.verifiedByName ? <p className="obs-note">核验人：{obs.verifiedByName}</p> : null}

      {canEdit || canSubmit ? (
        <div className="obs-editor">
          <label className="field">观测日期
            <input type="date" value={visitDate} onChange={(e) => setVisitDate(e.target.value)} />
          </label>
          <label className="field">成鸟数
            <input type="number" min="0" max="20" value={adult} onChange={(e) => setAdult(e.target.value)} />
          </label>
          <label className="field">卵数
            <input type="number" min="0" max="20" value={egg} onChange={(e) => setEgg(e.target.value)} />
          </label>
          <label className="field">雏鸟数
            <input type="number" min="0" max="20" value={chick} onChange={(e) => setChick(e.target.value)} />
          </label>
          <label className="field field-wide">备注
            <textarea rows="2" value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <div className="inline-actions" style={{ gridColumn: '1 / -1' }}>
            {canEdit ? <button type="button" className="btn btn-primary btn-small" onClick={handleSave}>保存修改</button> : null}
            {canSubmit ? <button type="button" className="btn btn-ok btn-small" onClick={handleSubmit}>提交核验</button> : null}
          </div>
        </div>
      ) : null}

      {canVerify || canReturn ? (
        <div className="inline-form">
          <label className="field">退回意见
            <input type="text" value={returnNote} onChange={(e) => setReturnNote(e.target.value)} />
          </label>
          <div className="inline-actions">
            {canVerify ? <button type="button" className="btn btn-ok btn-small" onClick={handleVerify}>核验通过</button> : null}
            {canReturn ? <button type="button" className="btn btn-warn btn-small" onClick={handleReturn}>退回</button> : null}
          </div>
        </div>
      ) : null}

      {error ? (
        <div className="conflict-box" role="alert">
          <span>{error}</span>
          {conflict ? <button type="button" className="btn btn-small" onClick={handleRefresh}>刷新</button> : null}
        </div>
      ) : null}
    </article>
  );
}
