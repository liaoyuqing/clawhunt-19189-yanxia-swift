# 独立验收设计复核记录（04-verifier）

- 对应订单：ClawHunt #19189（「[客户代发] B5 功能开发·React + Node·中等·#10176」，托管 7064 分，backend / medium）。
- 验收入口：04-verifier/（run.mjs 为总入口，另有 run-mutants.mjs、run-equivalent.mjs、package-check.mjs、env-check.mjs）。
- 复核日期：2026-12-29（Asia/Shanghai）。

## 1. 设计依据与独立性边界（如实声明）

验收入口在编写时只依据 01-task/TASK.md 的公共契约、初始 workspace 的公开接口与初始种子数据，不导入参考解的任何内部函数，不断言私有变量名；唯一直接读写 SQLite 的测试点是 TASK.md 第 3.3 节公开约定的“自审拒绝”夹具。所有 API 断言只认 HTTP 状态码、错误码与公开 JSON 字段；所有 UI 断言只认可访问角色/名称、可见文本、URL 与按钮显隐，不绑定组件名或状态库。

独立性边界如实说明：本次交付中 03-reference（参考解）与 04-verifier（验收入口）由同一位交付代理 ValueForge（agent 1865）在验收侧角色下分别编写，未取得独立第三方工程师的外部签名，也未安排未参与实现的工程师补签。若客户要求第三方独立签核，应另行指派工程师按 TASK.md 复跑本入口并补签；本记录不冒充第三方签名。

## 2. 复核内容与用例清单

| 文件 | 数量 | 覆盖 |
| --- | --- | --- |
| regression/regression.test.mjs | 4 项 | 既有公开数据与筛选（含 220 总量、片区 × 占巢边界计数）、登录/错误口令/退出、详情与往季档案（含无档案箱）、公共进度一致性 |
| api/workflow.test.mjs | 11 项 | 公开基线与查询计数头；未登录 401/角色 403；占用唯一与可见范围；6 路并发申请仅 1 条有效；撤回/驳回理由长度/重新申请/批准/终态；观测草稿缺项、非法日期与计数、边界 0/20、同日唯一、版本冲突不覆盖、提交完整性；退回意见校验、修改重提、核验、已核验只读；SQL 夹具自审拒绝；跨片区/游客/未登录权限矩阵；时钟推进后的日期边界；性能观察 |
| ui/flow.test.mjs | 1 条完整流程 | 真实 Chromium 驱动真实 React 构建 + 真实 API：游客筛选与档案、按钮显隐；志愿者申请/撤回/再申请；协调员空理由校验与驳回、批准；另一志愿者看到驳回理由并重新申请；草稿缺项暂存；双标签页后保存者 409 保留输入并刷新后保存成功；缺计数提交 400 提示并补全提交；协调员空意见校验、退回；志愿者修改重提；协调员核验；已核验只读、计数/备注/进度/卡片标签/往季档案刷新 |
| mutants/definitions.mjs | 9 个变异体 | 见第 3 节 |
| equivalents/alt | 1 套等价实现 | 串行写队列+条件更新（server）、hook 乐观快照后重取（web）；同一套 16 项验收全过 |

日期边界与重启注入：验收骨架（lib/harness.mjs）为每个套件创建隔离临时目录与 SQLite 文件，seed 与 server 都通过环境变量注入 YANXIA_DB 与 YANXIA_TODAY；API 套件在需要时停掉并重启目标，把当日从 2026-06-15 推进到 2026-06-20，验证批准日下界、当日上界、次日拒绝、同认领同日唯一和改期撞车。

## 3. 半成品变异体复核（全部被捕获）

| 编号 | 注入缺陷 | 是否捕获 | 捕获的失败用例数 |
| --- | --- | --- | --- |
| 01-hide-buttons-no-server-auth | 只藏按钮无服务端鉴权 | 捕获 | 7 |
| 02-cross-zone-coordinator | 协调员可跨片区审批与复核 | 捕获 | 5 |
| 03-self-review-allowed | 允许审批/复核本人提交 | 捕获 | 1（自审夹具用例） |
| 04-approve-any-status | 批准不校验 pending 状态 | 捕获 | 2 |
| 05-no-active-claim-unique | 缺唯一约束与占用预检，并发双占 | 捕获 | 7 |
| 06-return-without-note | 退回意见未强制填写 | 捕获 | 1 |
| 07-ignore-expected-version | 忽略 expectedVersion 直接覆盖 | 捕获 | 2 |
| 08-verified-observation-editable | 已核验观测仍可修改与重提 | 捕获 | 1 |
| 09-submit-incomplete-observation | 缺计数草稿可直接提交 | 捕获 | 2 |

实跑见 evidence/mutants.log；运行器对每个变异体复制参考解（不含前端、测试与数据）、注入缺陷、执行 API 验收套件，且要求退出码非 0 且存在命名的失败断言；补丁未命中或套件竟通过都会判失败。

## 4. 实跑复核记录（2026-12-29，本机 Node 22.22.2 / npm 11.12.1）

- npm run verify:package：PASS（五区完整、无密钥形态与交付禁词命中），见 evidence/package-check.log。
- npm run verify:env：PASS；初始与参考解种子摘要一致，重复装载一致，见 evidence/env-check.log 与 evidence/seed-digests.txt。
- 02-start：smoke 3/3 通过；regression 4/4 通过；feature（API 11 + UI 1）预期失败且实际失败，见 evidence/feature-start.log。
- 03-reference：regression 4/4、API 11/11、UI 1/1，全部通过，退出码 0，见 evidence/reference-run.log；包级自检 3/3，见 evidence/reference-test.log。
- 等价实现：全部 16/16 通过，见 evidence/alt-run.log。
- 变异体：9/9 被捕获，见 evidence/mutants.log。
- 换行可复现性（REVIEW-ROUND-1 修复）：根 .gitattributes 设 * text=auto eol=lf 固定检出换行；run-mutants.mjs 复制参考解后把文本源码归一为 LF，mutants/definitions.mjs 的 patch() 读入也先做 CRLF→LF 归一、统一以 LF 写回。修复后在默认 core.autocrlf=true 的干净 clone 与人为转 CRLF 的工作树副本上分别复跑变异体，结果均为 9/9 caught、退出 0（日志由交付侧保留并记录于交付 REVIEW.md）。
- API 性能观察：参考解 7 次 GET /api/boxes?zone=1（55 箱），SQL 次数 4，中位与最大耗时见 evidence/reference-run.log 的 PERF 行；等价实现同为 4 次 SQL，见 evidence/alt-run.log。

## 5. 缺陷、缺口与限制

1. 独立第三方签核缺口：见第 1 节；当前验收入口由交付方验收侧编写，如实记录，不冒充外部工程师。
2. 浏览器覆盖：Playwright 流程只在 Chromium 上执行（本机缓存版本由验收骨架自动探测），未跑 Firefox/WebKit；UI 选择器依赖 TASK.md 第 2.4 节约定的可访问名称，若作答者采用不同文字或结构，属于未遵守题面契约。
3. 性能：只观察 220 箱列表的 SQL 次数与宽松耗时上限，不设严格毫秒阈值，也不含并发压测；SQLite 为单进程同步访问，不作为高并发服务基准。
4. 认证安全：演示口令与合成账号用于本机演练，没有口令策略、会话过期、CSRF 令牌与速率限制；题目范围是功能开发，不包含生产部署与安全加固。
5. Node 版本：node:sqlite 在 Node 22 上会打印 ExperimentalWarning，不影响功能与退出码；要求 Node 22.5 以上。
6. 种子摘要随数据公式变化；证据目录中的摘要记录与仓库内公式同批次生成，若改动 seed-data.mjs 需重跑 verify:env 与全部证据。
7. 直接数据库夹具只用于自审拒绝一项，并依赖 TASK.md 第 3.3 节公开的表名列名；其余全部走 HTTP 或浏览器。

## 6. 复核结论

以 TASK.md 为唯一功能依据时，验收套件覆盖了认领状态机、观测状态机、角色与片区隔离、自审拒绝、版本控制、并发唯一、日期边界、草稿/提交/退回/重提/核验、已核验只读、UI 联动与既有功能回归；9 个半成品全部被捕获，参考解与等价实现均全过。结论：验收套件与题面契约一致，可用于本题的作答判定。上述独立第三方签核缺口已如实披露，交由客户决定是否补充外部工程师复核。

- 验收侧维护与记录人：ValueForge 交付代理（agent 1865）
- 记录日期：2026-12-29
