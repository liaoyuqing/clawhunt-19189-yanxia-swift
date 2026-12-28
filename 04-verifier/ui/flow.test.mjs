// 真实浏览器交互验收（Playwright + 真实 React 构建 + 真实 API）。
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { resolveTarget, makeTempDir, seedTarget, startTarget, buildTarget, launchBrowser, DEFAULT_TODAY } from '../lib/harness.mjs';

const targetDir = resolveTarget();
const tmp = makeTempDir('yanxia-ui-');
const dbFile = path.join(tmp, 'ui.sqlite');
const TODAY = DEFAULT_TODAY;
const SHOTS = process.env.YANXIA_SCREENSHOT_DIR || '';
let srv;
let browser;

async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name) });
}

function newContext() {
  return browser.newContext({ viewport: { width: 1280, height: 1000 } });
}

async function loginAs(page, username, displayName) {
  await page.goto(srv.base + '/');
  await page.getByRole('heading', { name: /檐下 · 城市雨燕巢箱观测站/ }).waitFor();
  await page.getByLabel('账号').fill(username);
  await page.getByLabel('口令').fill('yanxia-demo');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.locator('.user-name').filter({ hasText: displayName }).waitFor();
}

async function openBox(page, zoneValue, occupancy, boxName) {
  await page.goto(srv.base + '/');
  await page.getByRole('heading', { name: /檐下 · 城市雨燕巢箱观测站/ }).waitFor();
  await page.getByLabel('片区', { exact: true }).locator('option[value="' + zoneValue + '"]').waitFor({ state: 'attached' });
  await page.getByLabel('片区', { exact: true }).selectOption(zoneValue);
  await page.getByLabel('占巢状态', { exact: true }).selectOption(occupancy);
  const card = page.getByRole('button', { name: new RegExp(boxName) });
  await card.waitFor();
  await card.click();
  const detail = page.getByRole('region', { name: '巢箱详情' });
  await detail.waitFor();
  return detail;
}

before(async () => {
  seedTarget(targetDir, dbFile, TODAY);
  buildTarget(targetDir);
  srv = await startTarget({ targetDir, dbFile, today: TODAY });
  browser = await launchBrowser();
});

after(async () => {
  if (browser) await browser.close();
  if (srv) await srv.stop();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('完整角色流程：筛选、登录、申请、审批、观测、退回重提、核验与冲突', async () => {
  // ① 游客：筛选、卡片、示意图、往季档案与按钮显隐
  const guestCtx = await newContext();
  const guest = await guestCtx.newPage();
  guest.setDefaultTimeout(12000);
  await guest.goto(srv.base + '/');
  await guest.getByRole('heading', { name: /巢箱列表（共 220 个）/ }).waitFor();
  assert.equal(await guest.locator('.box-card').count(), 220);
  assert.equal(await guest.getByLabel('账号').count(), 1, '游客应看到登录表单');

  await guest.getByLabel('片区', { exact: true }).locator('option[value="3"]').waitFor({ state: 'attached' });
  await guest.getByLabel('片区', { exact: true }).selectOption('3');
  await guest.getByLabel('占巢状态', { exact: true }).selectOption('vacant');
  await guest.getByRole('heading', { name: /巢箱列表（共 14 个）/ }).waitFor();
  let texts = await guest.locator('.box-card').allTextContents();
  assert.equal(texts.length, 14);
  assert.ok(texts.every(t => t.includes('山谷口') && t.includes('空置')));

  await guest.getByLabel('片区', { exact: true }).selectOption('1');
  await guest.getByRole('heading', { name: /巢箱列表（共 15 个）/ }).waitFor();
  await guest.getByLabel('占巢状态', { exact: true }).selectOption('occupied');
  await guest.getByRole('heading', { name: /巢箱列表（共 40 个）/ }).waitFor();
  texts = await guest.locator('.box-card').allTextContents();
  assert.ok(texts.every(t => t.includes('东岸老城') && t.includes('已占巢')));
  await guest.getByLabel('占巢状态', { exact: true }).selectOption('vacant');
  await guest.getByRole('heading', { name: /巢箱列表（共 15 个）/ }).waitFor();

  let detail = await openBox(guest, '1', 'vacant', '东岸老城·10号巢箱');
  let detailText = await detail.textContent();
  assert.match(detailText, /YX-010/);
  assert.match(detailText, /往季档案/);
  assert.match(detailText, /2024 繁殖季[\s\S]*2025 繁殖季/);
  assert.equal(await detail.locator('svg[role="img"]').count() >= 1, true, '示意图应渲染');
  assert.equal(await detail.getByRole('button', { name: '申请认领' }).count(), 0);
  assert.equal(await detail.getByRole('button', { name: '批准' }).count(), 0);
  assert.equal(await detail.getByRole('button', { name: '新建观测' }).count(), 0);
  assert.ok(detailText.includes('游客仅可见公开巢箱与聚合进度'));
  await shot(guest, '01-guest-detail.png');
  await guestCtx.close();

  // ② 志愿者林岚：登录、申请、撤回、再次申请
  const linCtx = await newContext();
  const lin1 = await linCtx.newPage();
  lin1.setDefaultTimeout(12000);
  await loginAs(lin1, 'vol-lin', '林岚');
  let linDetail = await openBox(lin1, '1', 'vacant', '东岸老城·10号巢箱');
  await linDetail.getByRole('button', { name: '申请认领' }).waitFor();
  assert.equal(await linDetail.getByRole('button', { name: '批准' }).count(), 0, '志愿者不应看到审批按钮');
  assert.equal(await linDetail.getByRole('button', { name: '新建观测' }).count(), 0, '未批准前不可新建观测');
  await linDetail.getByRole('button', { name: '申请认领' }).click();
  await linDetail.getByRole('article', { name: /认领申请 \d+ · 待审批/ }).waitFor();
  await linDetail.getByRole('button', { name: '撤回申请' }).waitFor();
  assert.equal(await linDetail.getByRole('button', { name: '申请认领' }).count(), 0, '待审批时不应显示再次申请');
  await lin1.locator('li[aria-label="片区进度 东岸老城"]').filter({ hasText: /待审 1/ }).waitFor();
  await linDetail.getByRole('button', { name: '撤回申请' }).click();
  await linDetail.getByRole('article', { name: /认领申请 \d+ · 已撤回/ }).waitFor();
  await linDetail.getByRole('button', { name: '申请认领' }).waitFor();
  await linDetail.getByRole('button', { name: '申请认领' }).click();
  await linDetail.getByRole('article', { name: /认领申请 \d+ · 待审批/ }).waitFor();

  // ③ 志愿者周野：在 05 号箱申请，用于驳回与重新申请展示
  const zhouCtx = await newContext();
  const zhou = await zhouCtx.newPage();
  zhou.setDefaultTimeout(12000);
  await loginAs(zhou, 'vol-zhou', '周野');
  let zhouDetail = await openBox(zhou, '1', 'vacant', '东岸老城·05号巢箱');
  await zhouDetail.getByRole('button', { name: '申请认领' }).click();
  await zhouDetail.getByRole('article', { name: /认领申请 \d+ · 待审批/ }).waitFor();

  // ④ 协调员沈砚：空理由驳回校验、填写理由驳回 05 号箱申请、批准 10 号箱申请
  const coordCtx = await newContext();
  const coord = await coordCtx.newPage();
  coord.setDefaultTimeout(12000);
  await loginAs(coord, 'coord-east', '沈砚');
  let coordDetail = await openBox(coord, '1', 'vacant', '东岸老城·05号巢箱');
  assert.equal(await coordDetail.getByRole('button', { name: '申请认领' }).count(), 0, '协调员不应看到申请按钮');
  let pendingCard = coordDetail.getByRole('article', { name: /认领申请 \d+ · 待审批/ });
  await pendingCard.waitFor();
  await pendingCard.getByRole('button', { name: '驳回' }).click();
  await pendingCard.getByRole('alert').filter({ hasText: '驳回理由须为 1–200 字' }).waitFor();
  await pendingCard.getByLabel('驳回理由').fill('巢箱靠近施工点，暂缓认领');
  await pendingCard.getByRole('button', { name: '驳回' }).click();
  let rejectedCard = coordDetail.getByRole('article', { name: /认领申请 \d+ · 已驳回/ });
  await rejectedCard.waitFor();
  await rejectedCard.getByText('驳回理由：巢箱靠近施工点，暂缓认领').waitFor();

  coordDetail = await openBox(coord, '1', 'vacant', '东岸老城·10号巢箱');
  pendingCard = coordDetail.getByRole('article', { name: /认领申请 \d+ · 待审批/ });
  await pendingCard.waitFor();
  await pendingCard.getByRole('button', { name: '批准' }).click();
  await coordDetail.getByRole('article', { name: /认领申请 \d+ · 已批准/ }).waitFor();
  assert.equal(await coordDetail.getByRole('button', { name: '新建观测' }).count(), 0, '协调员不能新建观测');
  await coord.locator('li[aria-label="片区进度 东岸老城"]').filter({ hasText: /已批准 1/ }).waitFor();
  await shot(coord, '02-coordinator-approved.png');

  // ⑤ 周野刷新：看到驳回理由，已释放并可重新申请
  zhouDetail = await openBox(zhou, '1', 'vacant', '东岸老城·05号巢箱');
  rejectedCard = zhouDetail.getByRole('article', { name: /认领申请 \d+ · 已驳回/ });
  await rejectedCard.waitFor();
  await rejectedCard.getByText('驳回理由：巢箱靠近施工点，暂缓认领').waitFor();
  await zhouDetail.getByRole('button', { name: '申请认领' }).click();
  await zhouDetail.getByRole('article', { name: /认领申请 \d+ · 待审批/ }).waitFor();

  // ⑥ 林岚刷新：已批准，新建观测草稿（缺雏鸟数也能暂存）
  linDetail = await openBox(lin1, '1', 'vacant', '东岸老城·10号巢箱');
  const approvedCard = linDetail.getByRole('article', { name: /认领申请 \d+ · 已批准/ });
  await approvedCard.waitFor();
  assert.equal(await linDetail.getByRole('button', { name: '申请认领' }).count(), 0);
  await linDetail.getByRole('button', { name: '新建观测' }).click();
  await approvedCard.getByLabel('观测日期').waitFor();
  assert.equal(await approvedCard.getByLabel('观测日期').inputValue(), TODAY);
  await approvedCard.getByLabel('成鸟数').fill('2');
  await approvedCard.getByLabel('卵数').fill('4');
  await approvedCard.getByLabel('备注').fill('初次巡护，成鸟在洞口停留');
  await approvedCard.getByRole('button', { name: '保存草稿' }).click();
  let obsCard1 = linDetail.getByRole('article', { name: '观测 ' + TODAY });
  await obsCard1.waitFor();
  await obsCard1.locator('.badge').filter({ hasText: '草稿' }).waitFor();
  assert.match(await obsCard1.textContent(), /成鸟 2 · 卵 4 · 雏鸟 —/);
  assert.equal(await obsCard1.getByRole('button', { name: '保存修改' }).count(), 1);
  assert.equal(await obsCard1.getByRole('button', { name: '提交核验' }).count(), 1);
  await shot(lin1, '03-volunteer-draft.png');

  // ⑦ 双标签页编辑同一草稿：后保存者收到版本冲突，保留输入，刷新后可继续保存
  const lin2 = await linCtx.newPage();
  lin2.setDefaultTimeout(12000);
  let linDetail2 = await openBox(lin2, '1', 'vacant', '东岸老城·10号巢箱');
  let obsCard2 = linDetail2.getByRole('article', { name: '观测 ' + TODAY });
  await obsCard2.waitFor();
  await obsCard1.getByLabel('成鸟数').fill('3');
  await obsCard1.getByLabel('备注').fill('A窗口更新');
  await obsCard1.getByRole('button', { name: '保存修改' }).click();
  await obsCard1.getByText('备注：A窗口更新').waitFor();
  await lin1.waitForTimeout(350);

  await obsCard2.getByLabel('备注').fill('B窗口更新');
  await obsCard2.getByRole('button', { name: '保存修改' }).click();
  const conflictAlert = obsCard2.getByRole('alert');
  await conflictAlert.waitFor();
  assert.match(await conflictAlert.textContent(), /刷新后重试/);
  assert.equal(await obsCard2.getByLabel('备注').inputValue(), 'B窗口更新', '冲突后应保留本地输入');
  await shot(lin2, '04-conflict-keeps-input.png');
  await conflictAlert.getByRole('button', { name: '刷新' }).click();
  await conflictAlert.waitFor({ state: 'detached' });
  assert.equal(await obsCard2.getByLabel('备注').inputValue(), 'B窗口更新', '刷新后仍保留输入');
  await obsCard2.getByRole('button', { name: '保存修改' }).click();
  await obsCard2.getByText('备注：B窗口更新').waitFor();
  await lin2.waitForTimeout(350);

  // ⑧ 缺计数提交被拒并保留草稿；补全后提交核验
  await obsCard2.getByRole('button', { name: '提交核验' }).click();
  const submitAlert = obsCard2.getByRole('alert');
  await submitAlert.waitFor();
  assert.match(await submitAlert.textContent(), /提交前须补齐成鸟数、卵数、雏鸟数/);
  await obsCard2.getByLabel('雏鸟数').fill('3');
  await obsCard2.getByRole('button', { name: '提交核验' }).click();
  await obsCard2.locator('.badge').filter({ hasText: '待核验' }).waitFor();
  await lin2.locator('li[aria-label="片区进度 东岸老城"]').filter({ hasText: /待核验 1/ }).waitFor();
  assert.equal(await obsCard2.getByRole('button', { name: '提交核验' }).count(), 0);

  // ⑨ 协调员退回：意见必填、状态与进度刷新
  coordDetail = await openBox(coord, '1', 'vacant', '东岸老城·10号巢箱');
  let coordObs = coordDetail.getByRole('article', { name: '观测 ' + TODAY });
  await coordObs.waitFor();
  await coordObs.locator('.badge').filter({ hasText: '待核验' }).waitFor();
  await coordObs.getByRole('button', { name: '退回' }).click();
  await coordObs.getByRole('alert').filter({ hasText: '退回意见须为 1–300 字' }).waitFor();
  await coordObs.getByLabel('退回意见').fill('请补充雏鸟数复核依据');
  await coordObs.getByRole('button', { name: '退回' }).click();
  await coordObs.locator('.badge').filter({ hasText: '已退回' }).waitFor();
  await coordObs.getByText('退回意见：请补充雏鸟数复核依据').waitFor();
  await coord.locator('li[aria-label="片区进度 东岸老城"]').filter({ hasText: /待核验 0/ }).waitFor();
  await shot(coord, '05-coordinator-returned.png');

  // ⑩ 林岚看到退回意见，修改后重提
  linDetail2 = await openBox(lin2, '1', 'vacant', '东岸老城·10号巢箱');
  obsCard2 = linDetail2.getByRole('article', { name: '观测 ' + TODAY });
  await obsCard2.locator('.badge').filter({ hasText: '已退回' }).waitFor();
  await obsCard2.getByText('退回意见：请补充雏鸟数复核依据').waitFor();
  await obsCard2.getByLabel('备注').fill('补充雏鸟出巢观察记录');
  await obsCard2.getByRole('button', { name: '提交核验' }).click();
  await obsCard2.locator('.badge').filter({ hasText: '待核验' }).waitFor();
  await lin2.locator('li[aria-label="片区进度 东岸老城"]').filter({ hasText: /待核验 1/ }).waitFor();

  // ⑪ 协调员核验通过，观测只读，进度与卡片状态刷新
  coordDetail = await openBox(coord, '1', 'vacant', '东岸老城·10号巢箱');
  coordObs = coordDetail.getByRole('article', { name: '观测 ' + TODAY });
  await coordObs.getByRole('button', { name: '核验通过' }).waitFor();
  await coordObs.getByRole('button', { name: '核验通过' }).click();
  await coordObs.locator('.badge').filter({ hasText: '已核验' }).waitFor();
  await coordObs.getByText('核验人：沈砚').waitFor();
  assert.equal(await coordObs.getByRole('button', { name: '核验通过' }).count(), 0, '核验后不再显示核验按钮');
  assert.equal(await coordObs.getByRole('button', { name: '退回' }).count(), 0, '核验后不再显示退回按钮');
  assert.equal(await coordObs.getByRole('button', { name: '保存修改' }).count(), 0, '协调员无修改入口');
  await coord.locator('li[aria-label="片区进度 东岸老城"]').filter({ hasText: /已核验 1/ }).waitFor();
  await shot(coord, '06-coordinator-verified.png');

  // ⑫ 林岚刷新：已核验只读、真实计数、备注、时间线与往季档案仍在
  linDetail2 = await openBox(lin2, '1', 'vacant', '东岸老城·10号巢箱');
  obsCard2 = linDetail2.getByRole('article', { name: '观测 ' + TODAY });
  await obsCard2.locator('.badge').filter({ hasText: '已核验' }).waitFor();
  const finalObsText = await obsCard2.textContent();
  assert.match(finalObsText, /成鸟 2 · 卵 4 · 雏鸟 3/);
  await obsCard2.getByText('备注：补充雏鸟出巢观察记录').waitFor();
  assert.equal(await obsCard2.getByRole('button', { name: '保存修改' }).count(), 0);
  assert.equal(await obsCard2.getByRole('button', { name: '提交核验' }).count(), 0);
  assert.equal(await obsCard2.getByRole('button', { name: '核验通过' }).count(), 0);
  assert.match(await linDetail2.textContent(), /往季档案[\s\S]*2024 繁殖季[\s\S]*2025 繁殖季/);
  const boxCard10 = lin2.locator('.box-card').filter({ hasText: '东岸老城·10号巢箱' });
  assert.match(await boxCard10.first().textContent(), /已认领/);
  await lin2.locator('li[aria-label="片区进度 东岸老城"]').filter({ hasText: /已核验 1/ }).waitFor();
  await shot(lin2, '07-volunteer-verified.png');

  await zhouCtx.close();
  await coordCtx.close();
  await linCtx.close();
});
