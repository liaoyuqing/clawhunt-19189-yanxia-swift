import { useState } from 'react';
import { api } from './api.js';

const CLAIM_STATUS_TEXT = { pending: '待审批', approved: '已批准', rejected: '已驳回', withdrawn: '已撤回' };

function numOrNull(text) {
  const trimmed = String(text == null ? '' : text).trim();
  return trimmed === '' ? null : Number(trimmed);
}

export function ClaimPanel(props) {
  const detail = props.detail;
  const user = props.user;
  const onRefresh = props.onRefresh;
  const onOptimistic = props.onOptimistic || function () {};
  const allowed = detail.allowedActions || { applyClaim: false, claim: {}, createObservation: [], observation: {} };
  const [errors, setErrors] = useState({});
  const [reasons, setReasons] = useState({});
  const [showNewObs, setShowNewObs] = useState(null);
  const [obsForm, setObsForm] = useState({ visitDate: props.today || '', adultCount: '', eggCount: '', chickCount: '', note: '' });

  const run = async (key, task) => {
    setErrors((prev) => ({ ...prev, [key]: '' }));
    try {
      await task();
      await onRefresh();
      return true;
    } catch (e) {
      setErrors((prev) => ({ ...prev, [key]: e.message }));
      try { await onRefresh(); } catch (ignored) { /* 刷新失败时保留错误提示 */ }
      return false;
    }
  };

  const applyClaim = () => run('apply', async () => {
    await api('/api/boxes/' + detail.box.id + '/claims', { method: 'POST', body: {} });
  });

  const withdraw = (claim) => run('c' + claim.id, async () => {
    onOptimistic({ type: 'claim', id: claim.id, status: 'withdrawn' });
    await api('/api/claims/' + claim.id + '/withdraw', { method: 'POST', body: { expectedVersion: claim.version } });
  });

  const approve = (claim) => run('c' + claim.id, async () => {
    onOptimistic({ type: 'claim', id: claim.id, status: 'approved' });
    await api('/api/claims/' + claim.id + '/approve', { method: 'POST', body: { expectedVersion: claim.version } });
  });

  const reject = (claim) => run('c' + claim.id, async () => {
    onOptimistic({ type: 'claim', id: claim.id, status: 'rejected' });
    await api('/api/claims/' + claim.id + '/reject', { method: 'POST', body: { expectedVersion: claim.version, reason: reasons[claim.id] || '' } });
  });

  const saveDraft = (claim) => run('newobs', async () => {
    await api('/api/observations', {
      method: 'POST',
      body: {
        claimId: claim.id,
        visitDate: obsForm.visitDate,
        adultCount: numOrNull(obsForm.adultCount),
        eggCount: numOrNull(obsForm.eggCount),
        chickCount: numOrNull(obsForm.chickCount),
        note: obsForm.note
      }
    });
    setShowNewObs(null);
    setObsForm({ visitDate: props.today || '', adultCount: '', eggCount: '', chickCount: '', note: '' });
  });

  const toggleNewObs = (claimId) => {
    setErrors((prev) => ({ ...prev, newobs: '' }));
    if (showNewObs === claimId) { setShowNewObs(null); return; }
    setObsForm({ visitDate: props.today || '', adultCount: '', eggCount: '', chickCount: '', note: '' });
    setShowNewObs(claimId);
  };

  const setField = (name, value) => setObsForm((prev) => ({ ...prev, [name]: value }));

  return (
    <section aria-label="认领申请">
      <h3>认领申请</h3>
      {user && user.role === 'volunteer' && allowed.applyClaim ? (
        <button type="button" className="btn btn-primary" onClick={applyClaim}>申请认领</button>
      ) : null}
      {errors.apply ? <div className="alert alert-inline" role="alert">{errors.apply}</div> : null}
      {!user ? <p className="muted">游客仅可见公开巢箱与聚合进度。登录后，志愿者可申请认领并记录观测，片区协调员可审批与复核。</p> : null}
      {detail.claims.length === 0 ? (
        user ? <p className="muted">本季还没有可查看的认领记录。</p> : null
      ) : (
        detail.claims.map((c) => {
          const acts = allowed.claim[c.id] || [];
          const canCreate = allowed.createObservation.indexOf(c.id) !== -1;
          return (
            <article key={c.id} className="claim-card" aria-label={'认领申请 ' + c.id + ' · ' + CLAIM_STATUS_TEXT[c.status]}>
              <div className="claim-row">
                <div>
                  <strong>认领 #{c.id}</strong>
                  <span className="muted"> · 申请人 {c.volunteerName || '本人'}</span>
                </div>
                <span className="badge" data-status={c.status}>{CLAIM_STATUS_TEXT[c.status]}</span>
              </div>
              {c.status === 'approved' ? <p className="obs-note">批准日期：{c.decidedOn || '—'} · 批准人：{c.decidedByName || '—'}</p> : null}
              {c.status === 'rejected' && c.rejectReason ? <p className="obs-note">驳回理由：{c.rejectReason}</p> : null}
              {acts.indexOf('withdraw') !== -1 ? (
                <div className="inline-actions"><button type="button" className="btn btn-small" onClick={() => withdraw(c)}>撤回申请</button></div>
              ) : null}
              {acts.indexOf('approve') !== -1 || acts.indexOf('reject') !== -1 ? (
                <div className="inline-form">
                  <label className="field">驳回理由
                    <input type="text" value={reasons[c.id] || ''} onChange={(e) => setReasons({ ...reasons, [c.id]: e.target.value })} />
                  </label>
                  {acts.indexOf('approve') !== -1 ? <button type="button" className="btn btn-ok" onClick={() => approve(c)}>批准</button> : null}
                  {acts.indexOf('reject') !== -1 ? <button type="button" className="btn btn-warn" onClick={() => reject(c)}>驳回</button> : null}
                </div>
              ) : null}
              {errors['c' + c.id] ? <div className="alert alert-inline" role="alert">{errors['c' + c.id]}</div> : null}
              {canCreate ? (
                <div className="inline-actions">
                  <button type="button" className="btn btn-small" onClick={() => toggleNewObs(c.id)}>{showNewObs === c.id ? '收起观测表单' : '新建观测'}</button>
                </div>
              ) : null}
              {canCreate && showNewObs === c.id ? (
                <div className="obs-card">
                  <div className="obs-editor">
                    <label className="field">观测日期
                      <input type="date" value={obsForm.visitDate} onChange={(e) => setField('visitDate', e.target.value)} />
                    </label>
                    <label className="field">成鸟数
                      <input type="number" min="0" max="20" value={obsForm.adultCount} onChange={(e) => setField('adultCount', e.target.value)} />
                    </label>
                    <label className="field">卵数
                      <input type="number" min="0" max="20" value={obsForm.eggCount} onChange={(e) => setField('eggCount', e.target.value)} />
                    </label>
                    <label className="field">雏鸟数
                      <input type="number" min="0" max="20" value={obsForm.chickCount} onChange={(e) => setField('chickCount', e.target.value)} />
                    </label>
                    <label className="field field-wide">备注
                      <textarea rows="2" value={obsForm.note} onChange={(e) => setField('note', e.target.value)} />
                    </label>
                  </div>
                  <div className="inline-actions">
                    <button type="button" className="btn btn-primary btn-small" onClick={() => saveDraft(c)}>保存草稿</button>
                  </div>
                  {errors.newobs ? <div className="alert alert-inline" role="alert">{errors.newobs}</div> : null}
                </div>
              ) : null}
            </article>
          );
        })
      )}
    </section>
  );
}
