// 半成品变异体：每个变异体在参考解副本上注入一种典型缺陷，验收测试必须能捕获。
import fs from 'node:fs';
import path from 'node:path';

function patch(root, rel, edits) {
  const file = path.join(root, rel);
  // 读入即把 CRLF 归一为 LF，写回统一用 LF：与检出换行（core.autocrlf）无关，补丁正则不因换行失配。
  let text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  for (const edit of edits) {
    if (typeof edit.from === 'string') {
      if (!text.includes(edit.from)) throw new Error('变异补丁未命中（' + rel + '）: ' + edit.from.slice(0, 80));
      text = text.replace(edit.from, edit.to);
    } else {
      if (!edit.from.test(text)) throw new Error('变异补丁正则未命中（' + rel + '）: ' + String(edit.from).slice(0, 80));
      text = text.replace(edit.from, edit.to);
    }
  }
  fs.writeFileSync(file, text, 'utf8');
}

export const MUTANTS = [
  {
    id: '01-hide-buttons-no-server-auth',
    title: '只藏按钮无服务端鉴权',
    description: '界面仍按 allowedActions 隐藏按钮，但服务端在未登录时伪造一个志愿者身份放行写接口。',
    apply(root) {
      patch(root, 'server/http.mjs', [{
        from: "  if (!req.user) throw new ApiError(401, 'UNAUTHENTICATED', '请先登录');\n  return req.user;",
        to: "  return req.user || { id: 2, username: 'vol-lin', display_name: '林岚', role: 'volunteer', zone_id: null };"
      }]);
    }
  },
  {
    id: '02-cross-zone-coordinator',
    title: '协调员可跨片区审批与复核',
    description: '去掉协调员操作时的片区归属校验，其他片区协调员也能批准、驳回、核验与退回。',
    apply(root) {
      patch(root, 'server/workflow.mjs', [
        {
          from: "  if (!box || box.zone_id !== user.zone_id) throw new ApiError(403, 'FORBIDDEN', '只能处理本人片区的认领申请');",
          to: "  if (!box) throw new ApiError(404, 'NOT_FOUND', '巢箱不存在');"
        },
        {
          from: /  if \(obs\.zone_id !== user\.zone_id\) throw new ApiError\(403, 'FORBIDDEN', '只能复核本人片区的观测记录'\);\n/,
          to: ''
        }
      ]);
    }
  },
  {
    id: '03-self-review-allowed',
    title: '允许审批或复核本人提交的记录',
    description: '去掉“不能处理本人认领/本人提交观测”的校验，保留角色与片区校验。',
    apply(root) {
      patch(root, 'server/workflow.mjs', [
        { from: /  if \(claim\.volunteer_id === user\.id\) throw new ApiError\(403, 'FORBIDDEN', '不能审批本人提交的认领申请'\);\n/, to: '' },
        { from: /  if \(obs\.volunteer_id === user\.id\) throw new ApiError\(403, 'FORBIDDEN', '不能复核本人提交的观测记录'\);\n/, to: '' },
        { from: "  if (user.role === 'coordinator' && boxZoneId === user.zone_id && claim.volunteer_id !== user.id && claim.status === 'pending') {", to: "  if (user.role === 'coordinator' && boxZoneId === user.zone_id && claim.status === 'pending') {" }
      ]);
    }
  },
  {
    id: '04-approve-any-status',
    title: '批准时不校验 pending 状态',
    description: '批准接口只校验版本，不校验认领是否为 pending，终态可被再次批准。',
    apply(root) {
      patch(root, 'server/workflow.mjs', [{
        from: /      if \(cur\.status !== 'pending'\) throw new ApiError\(409, 'STATE_CONFLICT', '只有待审批的认领可以批准'\);\n/,
        to: ''
      }]);
    }
  },
  {
    id: '05-no-active-claim-unique',
    title: '缺少有效认领唯一约束与占用预检',
    description: '去掉部分唯一索引并去掉申请前的占用检查，并发申请出现多条有效认领。',
    apply(root) {
      patch(root, 'server/db.mjs', [{ from: /^.*ux_claims_active.*\n/m, to: '' }]);
      patch(root, 'server/workflow.mjs', [{
        from: /^[ \t]*const active = db\.prepare\("SELECT id FROM claims WHERE season_id = \? AND box_id = \? AND status IN \('pending', 'approved'\)"\)\.get\(season\.id, box\.id\);\n[ \t]*if \(active\) throw new ApiError\(409, 'STATE_CONFLICT', '该巢箱本季已有待审或已批准的认领'\);\n/m,
        to: ''
      }]);
    }
  },
  {
    id: '06-return-without-note',
    title: '退回意见未强制填写',
    description: '退回接口去掉意见必填与长度校验，空意见也能退回。',
    apply(root) {
      patch(root, 'server/workflow.mjs', [{
        from: /^[ \t]*if \(!note \|\| charLength\(note\) > 300\) throw new ApiError\(400, 'VALIDATION_ERROR', '退回意见须为 1–300 字'\);\n/m,
        to: ''
      }]);
    }
  },
  {
    id: '07-ignore-expected-version',
    title: '忽略 expectedVersion 直接覆盖草稿',
    description: '修改观测草稿时不校验版本，更新语句也不带版本条件，过期请求会覆盖别人的修改。',
    apply(root) {
      patch(root, 'server/workflow.mjs', [
        {
          from: /        if \(cur\.version !== expected\) throw new ApiError\(409, 'VERSION_CONFLICT', '记录已被更新的请求修改，请刷新后重试'\);\n        if \(!EDITABLE_OBS\.includes\(cur\.status\)\) throw new ApiError\(409, 'STATE_CONFLICT', '只有草稿或已退回的观测可以修改'\);/,
          to: "        if (!EDITABLE_OBS.includes(cur.status)) throw new ApiError(409, 'STATE_CONFLICT', '只有草稿或已退回的观测可以修改');"
        },
        {
          from: "note = ?, updated_at = ?, version = version + 1 WHERE id = ? AND version = ?').run(",
          to: "note = ?, updated_at = ?, version = version + 1 WHERE id = ?').run("
        },
        {
          from: "          id,\n          expected\n        );",
          to: "          id\n        );"
        }
      ]);
    }
  },
  {
    id: '08-verified-observation-editable',
    title: '已核验观测仍可修改与重提',
    description: '把 verified 也加入可编辑状态集合，已核验观测可被再次修改或提交。',
    apply(root) {
      patch(root, 'server/workflow.mjs', [{
        from: "const EDITABLE_OBS = ['draft', 'returned'];",
        to: "const EDITABLE_OBS = ['draft', 'returned', 'verified'];"
      }]);
    }
  },
  {
    id: '09-submit-incomplete-observation',
    title: '提交不完整观测也能通过',
    description: '去掉提交时的计数齐全校验，缺项草稿也能进入待核验。',
    apply(root) {
      patch(root, 'server/workflow.mjs', [{
        from: /    if \(head\.adult_count === null \|\| head\.egg_count === null \|\| head\.chick_count === null\) \{\n[ \t]*throw new ApiError\(400, 'VALIDATION_ERROR', '提交前须补齐成鸟数、卵数、雏鸟数'\);\n    \}\n    parseCount\(head\.adult_count, '成鸟数', true\);\n    parseCount\(head\.egg_count, '卵数', true\);\n    parseCount\(head\.chick_count, '雏鸟数', true\);\n/,
        to: ''
      }]);
    }
  }
];
