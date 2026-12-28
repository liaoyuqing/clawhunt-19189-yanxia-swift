# 任务说明：檐下 · 城市雨燕巢箱观测站 —— 繁殖季认领与观测复核

## 0. 题目定位

- 技术栈：React 18 + Vite 5 + Node 22 + Express 4 + SQLite（node:sqlite）。
- 难度：中等。本题是真实开发场景的全栈功能开发任务：在既有站点上完成「认领申请 → 审批 → 观测记录 → 退回重提 → 核验」全流程，覆盖页面与接口联动、角色权限、版本冲突、并发约束与原有功能回归。
- 交付形态：一道完整的「React + Node·功能开发」题 —— 任务说明（本文件）、初始 workspace（02-start）、参考解（03-reference）、verifier（04-verifier）齐全，另附来源与授权（05-provenance）。

## 1. 背景与初始 workspace

「檐下」是虚构城市临川的雨燕巢箱观测站。2026 繁殖季（2026-05-01 至 2026-08-31）已经开始，往季档案已经归档。站点目前只有既有功能（在 02-start 内）：

- 三种角色登录与退出：访客（visitor）、志愿者（volunteer）、片区协调员（coordinator），统一演示口令 yanxia-demo。
- 8 个合成演示账号：guest-view；vol-lin（林岚）、vol-zhou（周野）、vol-xu（许禾）；coord-east（沈砚，东岸老城）、coord-bay（江澄，河湾新城）、coord-valley（穆青，山谷口）、coord-campus（顾棠，学府片区）。
- 4 个片区、220 个巢箱（每片区 55 个）的卡片列表，支持片区与占巢状态（已占巢/空置）筛选。
- 巢箱详情：SVG 示意图、生境与安装年份、本季占巢状态、往季档案（2024/2025 繁殖季的记录）。
- 公开聚合进度：各片区巢箱数、已占巢数、空置数。
- 冒烟测试：02-start/test/smoke.test.mjs。

初始 workspace 缺少认领与观测两套新功能：没有认领申请、审批、观测草稿/提交/退回/核验接口与页面。任务是在不破坏既有登录、筛选、详情与档案的前提下补齐它们。

## 2. 功能需求与业务规则

### 2.1 认领状态

状态：pending（待审批）、approved（已批准）、rejected（已驳回）、withdrawn（已撤回）。

1. 仅志愿者（volunteer）可用本人会话申请认领，初始状态 pending，version=1；协调员与访客不可申请。
2. 申请人本人可把 pending 撤回为 withdrawn。
3. 仅巢箱所属片区的协调员可以把 pending 批准为 approved，或驳回为 rejected；驳回必须填写 1–200 字（去除首尾空白后计）理由；其他片区协调员不可审批。
4. 协调员不能审批本人提交的认领（自审拒绝）。待审批与已批准为终态前的占用：同一繁殖季、同一巢箱至多存在一条 pending 或 approved 认领；已批准、已驳回、已撤回都是终态，不可再改。
5. 撤回或驳回后立即释放巢箱，其他志愿者（含原申请人）可重新申请；被驳回的认领保留驳回理由与审批人、审批日期。
6. 并发申请必须由数据库唯一约束与事务保证只产生一条有效认领，其余请求返回 409；不得出现并列 pending/approved。

### 2.2 观测流转

状态：draft（草稿）、submitted（待核验）、verified（已核验）、returned（已退回）。

1. 仅已批准认领的本人志愿者可新建观测；初始为 draft，version=1。非本人、未批准认领或协调员不可新建。
2. 观测字段：visitDate（YYYY-MM-DD）、adultCount、eggCount、chickCount、note。计数为空或 0–20 的整数；note 至多 300 字（可为空）。
3. visitDate 必须是有效日期，且同时满足：在认领所属繁殖季 starts_on 与 ends_on 之间；不早于认领批准日（decided_on）；不晚于服务端当日（今天）。
4. 同一认领、同一 visitDate 至多一条观测（含草稿），重复返回 409。
5. 草稿可暂存，计数允许暂缺（为空）；提交核验时三项计数必须齐全且为 0–20 的整数，visitDate 仍须满足第 3 条。
6. 认领人本人可修改 draft 或 returned 观测的字段，可把 draft 或 returned 提交为 submitted；submitted 在待核验期间不可由认领人改写；verified 永久只读，任何再修改、重提、退回、再次核验都必须被拒绝。
7. 片区协调员可把 submitted 核验为 verified，或附 1–300 字退回意见退回为 returned；不能复核本人提交的观测；其他片区不可复核。
8. 被退回的观测由认领人修改后重新提交核验；退回意见保留最近一次内容，重提后状态回到 submitted。
9. 每一条认领与观测都带 version。所有写操作（撤回、批准、驳回、修改观测、提交、核验、退回）都必须携带 expectedVersion；版本过期返回 409 且不得覆盖任何字段。新建操作不需要 expectedVersion。

### 2.3 权限、可见范围与 HTTP 约定

- 身份只认服务端会话 Cookie yx_sid（HttpOnly、SameSite=Lax、Path=/），不信任前端传入的角色、片区或所有者字段。
- 未登录返回 401；角色不符、越权、跨片区、自审/自复核返回 403；资源不存在返回 404；字段校验失败返回 400；状态冲突、唯一占用冲突、同日重复与版本过期返回 409；业务错误统一 JSON：{"error":{"code":"...","message":"..."}}。
- 错误码建议：VALIDATION_ERROR(400)、UNAUTHENTICATED(401)、FORBIDDEN(403)、NOT_FOUND(404)、STATE_CONFLICT(409)、VERSION_CONFLICT(409)。
- 游客仅看到公开巢箱、往季档案与聚合进度；志愿者只看到本人的认领与观测（按箱详情内过滤），看不到他人的申请人与观测明细；片区协调员只看到本片区巢箱的全部认领与观测；其他片区协调员看不到明细，也不能操作。
- 箱列表的占巢状态与 claimState 为公开聚合信息（none/pending/approved）；箱详情返回的 claims/observations 数组按角色过滤，allowedActions 告诉界面当前用户可执行的动作。

### 2.4 界面要求（可访问名称是验收选择器契约）

沿用初始 workspace 的布局与标签，新增如下交互，按钮须按服务端返回的 allowedActions 显隐/禁用：

- 登录：输入框标签「账号」「口令」，按钮「登录」；登录后显示「显示名（角色）」，按钮「退出登录」。
- 筛选：下拉「片区」（选项文字：全部片区、四个片区名；值可为片区 id）；下拉「占巢状态」（值 all/occupied/vacant，选项文字：全部、已占巢、空置）。
- 公共进度：区域名含「公共进度」；每个片区的列表项可访问名称为「片区进度 <片区名>」，文本展示「巢箱 N · 已占巢 N · 空置 N · 待审 N · 已批准 N · 待核验 N · 已核验 N」（部署可选显示已退回数）。
- 巢箱卡片：按钮可访问名称包含巢箱名（如「东岸老城·10号巢箱」）；参考解在卡片上额外显示认领状态标签「认领待审」或「已认领」。
- 详情：区域 role=region 且可访问名称「巢箱详情」；包含往季档案（保留初始内容）。
- 认领区域可访问名称「认领申请」：志愿者在可申请时看到按钮「申请认领」；待审批时看到按钮「撤回申请」；协调员看到「驳回理由」输入框与按钮「批准」「驳回」；认领卡片为 article，可访问名称格式「认领申请 <编号> · <状态文字>」，状态文字为 待审批/已批准/已驳回/已撤回；已驳回卡片显示「驳回理由：...」。
- 观测：本人已批准认领出现按钮「新建观测」；表单标签「观测日期」「成鸟数」「卵数」「雏鸟数」「备注」，按钮「保存草稿」。已有草稿/退回稿卡片内联编辑，标签相同，按钮「保存修改」「提交核验」。观测卡片为 article，可访问名称「观测 <visitDate>」，状态徽标文字 草稿/待核验/已核验/已退回；卡片显示「成鸟 X · 卵 Y · 雏鸟 Z」、备注、「退回意见：...」、「核验人：...」。
- 协调员在待核验观测卡片内看到「退回意见」输入框与按钮「核验通过」「退回」。
- 版本冲突（另开标签页先保存）：后保存的页面不得丢失已输入内容，必须在观测卡片内显示 role=alert 的提示（含「刷新后重试」类文案）与按钮「刷新」；点击刷新后仍保留输入，并可携带新版本再次保存成功。
- 校验失败（如空驳回理由、空退回意见、缺计数提交）显示 role=alert 的错误文案；提交缺计数的提示须包含「提交前须补齐成鸟数、卵数、雏鸟数」，空驳回理由提示须包含「驳回理由须为 1–200 字」，空退回意见提示须包含「退回意见须为 1–300 字」。
- 任何写操作成功后，界面重新取数：列表、公共进度、详情、观测记录与认领状态同步刷新；既有筛选、详情、往季档案与登录行为不回归。

## 3. HTTP 接口契约（验收依据）

基础路径 /api，JSON。除特别说明外，写操作须登录 Cookie yx_sid，并携带 expectedVersion。

### 3.1 既有接口（不得回归）

- POST /api/auth/login {username, password} → 200 {user:{id,username,displayName,role,zoneId}}，Set-Cookie；错误口令 401。
- POST /api/auth/logout → 200 {ok:true}。
- GET /api/me → 200 {user}（未登录 user=null）。
- GET /api/meta → 200 {today, currentSeason, seasons[], zones[]}；today 取服务端时钟。
- GET /api/boxes?zone=<id>&occupancy=all|occupied|vacant → 200 {season, boxes[], total}；每箱含 id, code, name, zoneId, zoneName, habitat, mapX, mapY, installedYear, occupancy（参考解增加 claimState）。
- GET /api/progress → 200 {season, zones[], totals}；片区项含 zoneId, zoneName, boxCount, occupiedCount, vacantCount（参考解增加 pendingClaims, approvedClaims, draftObservations, submittedObservations, verifiedObservations, returnedObservations）。
- GET /api/boxes/:id → 200 {box, season, occupancy, history[]}（参考解增加 claimState, claims[], observations[], allowedActions）。history 项含 seasonId, seasonYear, seasonName, adultCount, eggCount, chickCount, outcome, note, recordedBy, recordedOn。

### 3.2 新增接口

- POST /api/boxes/:boxId/claims（志愿者）→ 201 {claim}；占用冲突 409。
- POST /api/claims/:id/withdraw {expectedVersion}（申请人本人志愿者）→ 200 {claim}。
- POST /api/claims/:id/approve {expectedVersion}（本片区协调员）→ 200 {claim}。
- POST /api/claims/:id/reject {expectedVersion, reason}（本片区协调员，reason 1–200 字）→ 200 {claim}。
- POST /api/observations {claimId, visitDate, adultCount?, eggCount?, chickCount?, note?}（已批准认领的本人志愿者）→ 201 {observation}，初始 draft。
- PATCH /api/observations/:id {expectedVersion, visitDate?, adultCount?, eggCount?, chickCount?, note?}（认领人本人，draft/returned）→ 200 {observation}；传入 null 可清空计数或备注；未传入的字段保持不变。
- POST /api/observations/:id/submit {expectedVersion}（认领人本人，draft/returned）→ 200 {observation}，状态 submitted。
- POST /api/observations/:id/verify {expectedVersion}（本片区协调员，非本人提交，submitted）→ 200 {observation}，状态 verified。
- POST /api/observations/:id/return {expectedVersion, note}（本片区协调员，非本人提交，submitted，note 1–300 字）→ 200 {observation}，状态 returned。

claim 字段：id, seasonId, boxId, volunteerId, volunteerName, status, rejectReason, appliedAt, decidedAt, decidedBy, decidedByName, decidedOn, version。
observation 字段：id, claimId, boxId, visitDate, adultCount, eggCount, chickCount, note, status, returnNote, submittedAt, verifiedAt, verifiedBy, verifiedByName, returnedAt, returnedBy, returnedByName, updatedAt, version。

allowedActions 结构：{applyClaim:boolean, claim:{<claimId>:["withdraw"|"approve"|"reject"...]}, createObservation:[claimId...], observation:{<obsId>:["edit"|"submit"|"verify"|"return"...]}}。

性能约束：GET /api/boxes 的 SQL 次数应为常数级（不随巢箱数量增长），响应头 X-Yanxia-Queries 给出该请求执行的 SQL 语句数（实现需设置；验收用宽松上限 12 次、单次耗时远低于 1.5 秒观察，不设易抖阈值）。

### 3.3 数据模型约定（验收夹具依赖）

参考解与等价实现在 SQLite 中使用以下表名与列名（验收的“自审拒绝”夹具会直接插入一条 volunteer 为协调员本人的认领与观测）：

- claims(id INTEGER PK, season_id, box_id, volunteer_id, status, reject_reason, applied_at, decided_at, decided_by, decided_on, version)；部分唯一索引：(season_id, box_id) WHERE status IN ('pending','approved')。
- observations(id INTEGER PK, claim_id, visit_date, adult_count, egg_count, chick_count, note, status, return_note, submitted_at, verified_at, verified_by, returned_at, returned_by, updated_at, version)；唯一索引：(claim_id, visit_date)。

若你的实现改变了这些表名或列名，自审拒绝夹具将无法注入，验收会失败；请沿用上述结构。

## 4. 环境与运行

- 要求 Node 22.5 及以上（使用内置 node:sqlite）、npm 10 及以上；不需要外网运行（仅 npm ci 安装依赖时需要访问 npm 注册表）。
- 安装：在仓库根执行 npm ci（依赖版本已锁定在 package-lock.json）。
- 种子：node 02-start/scripts/seed.mjs 或 node 03-reference/scripts/seed.mjs；数据库默认位于各包 data/yanxia.sqlite，可用 YANXIA_DB 覆盖；可重复装载，摘要一致。
- 构建：npm run build:start 或 npm run build:reference（生成各包 web/dist）。
- 启动：在各包目录执行 npm start（或 node server/index.mjs）。环境变量：PORT（0 表示系统分配；默认 4317）、YANXIA_DB（SQLite 文件）、YANXIA_TODAY（注入服务端当日，YYYY-MM-DD）。启动成功后标准输出打印一行 YANXIA_READY <实际端口>。
- 时钟：服务端默认演示日为 2026-06-15（DEMO_TODAY）；设置 YANXIA_TODAY 可推进或回退“今天”。所有日期校验与 decided_on 都只认服务端时钟（测试可通过重启服务注入不同日期）。
- 验收环境：各包需能被这样的命令独立启动：node <包目录>/server/index.mjs，并读取上述环境变量；前端由 Express 托管 <包目录>/web/dist。

## 5. 验收标准（原文）与验证方式

AC1（原文 1）：一道完整的「React + Node·功能开发」题：任务说明、初始 workspace、参考解、verifier 齐全。
   —— 对应本文件、02-start、03-reference、04-verifier；npm run verify:package 验五区完整。
AC2（原文 2）：环境能独立启动并稳定复现。
   —— npm run verify:env 验 Node/SQLite/锁文件/三次装载摘要一致；npm run seed 可重复装载。
AC3（原文 3）：verifier 由工程师独立设计复核，覆盖功能与回归，含正确性检查，适用时含性能/交互。
   —— 04-verifier/REVIEW.md 记录设计复核与独立性边界；npm run test:reference 覆盖回归 4 项、API 11 项、Playwright 交互 1 条完整流程；性能观察记录在 API 套件中。
AC4（原文 4）：不完整实现与规避测试不通过；不同正确实现均通过。
   —— 02-start 上新功能套件预期失败（npm run test:start:feature）；npm run test:mutants 的 9 个半成品变异体必须全部被捕获；npm run test:equivalent 在等价实现（串行写队列+条件更新、hook 乐观快照后重取）上全部通过。
AC5（原文 5）：附来源与授权说明。
   —— 05-provenance/PROVENANCE.md、THIRD-PARTY-NOTICES.md 与 LICENSES/ 两份许可证。

运行验收入口（仓库根执行，先 npm ci）：

~~~text
npm run verify:package
npm run verify:env
npm run test:start:smoke
npm run test:start:regression
npm run test:start:feature
npm run test:reference
npm run test:mutants
npm run test:equivalent
~~~

## 6. 正常案例与失败案例

### 6.1 正常案例（参考解全部通过）

1. 林岚（vol-lin）在东岸老城 10 号巢箱申请认领 → 状态待审批；撤回后重新申请；沈砚（coord-east）批准 → 已批准。
2. 林岚新建观测草稿（日期 2026-06-15，成鸟 2、卵 4，暂缺雏鸟，备注）→ 草稿；补雏鸟 3 后提交待核验。
3. 沈砚退回并填写意见；林岚修改备注后重提；沈砚核验通过 → 已核验，林岚与沈砚都无法再修改或退回。
4. 周野（vol-zhou）在 05 号巢箱申请，被沈砚以「巢箱靠近施工点，暂缓认领」驳回；周野刷新后看到理由并可重新申请。
5. 双标签页同时编辑同一草稿：先保存者成功；后保存者收到版本冲突提示并保留输入，点击刷新后再次保存成功。
6. 既有功能：游客按片区+占巢状态筛选（如山谷口+空置 = 14 个、东岸老城+空置 = 15 个、东岸老城+已占巢 = 40 个）；10 号巢箱显示 2024 与 2025 往季档案；13 号巢箱暂无往季记录；登录/退出正常。

### 6.2 失败案例（必须有对应拒绝结果）

1. 未登录写操作 → 401；志愿者尝试审批/核验 → 403；协调员尝试申请认领/新建观测/修改观测 → 403；访客申请或新建 → 403。
2. 协调员审批或复核其他片区 → 403；审批本人认领或复核本人观测（SQL 夹具）→ 403。
3. 同一箱已有 pending/approved → 再次申请 409；6 个并发申请只有 1 个 201，其余 409。
4. 撤回/驳回/批准后再改 → 409；旧 expectedVersion 的写操作 → 409 且字段不被覆盖。
5. 驳回理由为空、超过 200 字、纯空白 → 400；退回意见为空或超过 300 字 → 400；备注超过 300 字 → 400；计数为 -1、21、1.5、字符串 → 400。
6. 观测日期早于批准日、晚于今天、超出赛季、非法日期（2026-02-30）→ 400；同日重复 → 409（创建或改期）；把日期改到后续与已有记录相同 → 409。
7. 缺计数的草稿提交 → 400；已提交后修改或重提 → 409；已核验后修改/重提/退回/再核验 → 409。
8. 未批准认领新建观测 → 409（本人）或 403（他人）；他人修改/提交 → 403。

## 7. 来源与授权

见 05-provenance/PROVENANCE.md 与 05-provenance/LICENSES/；代码 MIT，题面/文档/合成数据/SVG 为 CC BY 4.0，客户永久、全球、免费、非独占用于 AI 模型训练与评测，可改写加工与再分发。
