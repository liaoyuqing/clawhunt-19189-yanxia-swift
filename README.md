# 檐下 · 城市雨燕巢箱观测站（React + Node 功能开发题 · 五区交付包）

订单 #19189 的交付仓库：一道完整的「React + Node·功能开发」题，含任务说明、初始 workspace、参考解、verifier、来源与授权。全部场景、数据、图形与代码为原创合成内容。

## 目录

| 区域 | 内容 |
| --- | --- |
| 01-task/TASK.md | 任务说明：背景、业务规则、HTTP 契约、界面可访问名称约定、正常与失败案例、环境说明 |
| 02-start/ | 初始 workspace：可运行但缺认领与观测功能的站点（登录、筛选、卡片、示意图、往季档案、进度） |
| 03-reference/ | 参考解：在 02-start 基础上完成认领、审批、观测、退回重提、核验全流程（SQLite 事务与部分唯一索引、React useReducer + 重取） |
| 04-verifier/ | 独立验收入口：回归、API、Playwright 交互、9 个半成品变异体、等价实现与 REVIEW.md |
| 05-provenance/ | 来源说明、授权、许可证文本与第三方依赖清单 |
| evidence/ | 本地实跑日志、截图与种子摘要记录 |

## 环境

- Node.js 22.5 及以上（使用内置 node:sqlite，实测 Node 22.22.2）。
- npm（实测 11.12.1）；安装依赖时需要访问 npm 注册表，运行与验收不需要外网。
- 验收浏览器：Playwright 会在首次使用时查找本机缓存的 Chromium；也可用环境变量 YANXIA_CHROME 指向本机 Chromium 可执行文件，或执行 npx playwright install chromium 安装。
- 换行与跨平台复现：仓库根 .gitattributes 设定 * text=auto eol=lf，Windows 默认 core.autocrlf=true 克隆同样检出 LF；变异体验证脚本（04-verifier/run-mutants.mjs 与 mutants/definitions.mjs）对复制出的文本源码再做 CRLF→LF 归一，因此处于 CRLF 工作树时也能得到与 LF 一致的变异体结果。

## 快速开始

~~~powershell
npm ci
npm run build:start
npm run build:reference
npm run seed

# 启动初始 workspace（默认端口 4317）
cd 02-start
npm start
# 启动参考解（示例端口 4318）
cd ..\03-reference
$env:PORT = '4318'
npm start
~~~

服务启动成功后标准输出打印 YANXIA_READY <端口>。可用环境变量：PORT（0 为系统分配）、YANXIA_DB（SQLite 文件路径，默认各包 data/yanxia.sqlite）、YANXIA_TODAY（注入服务端当日）。演示时钟默认 2026-06-15；所有日期规则只认服务端时钟。

浏览器打开站点后可使用合成演示账号：

| 账号 | 显示名 | 角色 | 片区 |
| --- | --- | --- | --- |
| guest-view | 来访观察员 | visitor | 无 |
| vol-lin | 林岚 | volunteer | 无 |
| vol-zhou | 周野 | volunteer | 无 |
| vol-xu | 许禾 | volunteer | 无 |
| coord-east | 沈砚 | coordinator | 东岸老城 |
| coord-bay | 江澄 | coordinator | 河湾新城 |
| coord-valley | 穆青 | coordinator | 山谷口 |
| coord-campus | 顾棠 | coordinator | 学府片区 |

统一口令 yanxia-demo（仅本机合成演示使用）。

## 合成数据

- 4 个虚构片区、220 个巢箱（每片区 55 个）、3 个繁殖季（2024/2025 往季档案、2026 当前季）、8 个演示账号、272 条往季档案记录。
- 种子由固定公式生成，无随机数；重复装载会得到同一组数据与同一 SHA-256 摘要。当前摘要见 evidence/seed-digests.txt（由 npm run verify:env 实算）。
- 初始数据中当前季无任何认领与观测；认领与观测全部由测试流程创建。

## 验收命令与预期

全部在仓库根执行。完整实跑日志见 evidence/ 目录。

| 命令 | 作用 | 预期 |
| --- | --- | --- |
| npm run verify:package | 五区文件清单、TASK 要素、密钥形态与交付禁词扫描 | 退出 0，打印 PASS |
| npm run verify:env | Node/SQLite 可用、依赖精确锁定、锁文件存在、种子两次重装与跨包摘要一致 | 退出 0，打印 PASS |
| npm run test:start:smoke | 初始 workspace 冒烟（公开读取、筛选、档案、登录、新接口尚未实现） | 3 项全过，退出 0 |
| npm run test:start:regression | 既有功能回归（公开数据、登录、档案、进度） | 4 项全过，退出 0 |
| npm run test:start:feature | 新功能验收应在初始 workspace 上失败 | 退出 0（脚本确认已失败），日志里 API 与 UI 均失败 |
| npm run test:reference | 参考解：回归 4 项 + API 11 项 + UI 1 条完整角色流程 | 16 项全过，退出 0 |
| npm run test:mutants | 9 个半成品变异体逐个运行 API 验收，必须全部被捕获 | 9/9 caught，退出 0 |
| npm run test:equivalent | 等价实现（串行写队列+条件更新、hook 乐观快照后重取）跑全部套件 | 16 项全过，退出 0 |
| node 03-reference/test/reference.test.mjs | 参考解包级自检（种子确定性、时钟注入、唯一索引） | 3 项全过 |

验收骨架说明：04-verifier/lib/harness.mjs 为每个套件使用隔离的临时 SQLite 与临时目录，按需构建目标前端，并以 node <目标>/server/index.mjs 启动目标；API 日期边界测试会重启目标服务注入不同 YANXIA_TODAY。API 测试只通过 HTTP 与公开 JSON 断言；唯一直接碰数据库的地方是“自审拒绝”夹具（插入一条 volunteer 为协调员本人的认领与观测，表名列名见 TASK.md 第 3.3 节）；UI 测试只用 Playwright 的可访问角色/名称、可见文本与公开结果。

## 设计与实现摘要

- 初始 workspace（02-start）：Express 4 + node:sqlite + React 18/Vite 5；路由只含 /api/auth/*、/api/me、/api/meta、/api/boxes、/api/boxes/:id、/api/progress；未实现写接口时统一 404 JSON。
- 参考解（03-reference）：server/workflow.mjs 集中实现认领与观测状态机；写操作在 BEGIN IMMEDIATE 事务中执行带 version 与状态条件的 UPDATE；claims 的部分唯一索引保证同季同箱只有一条 pending/approved，observations 的 (claim_id, visit_date) 唯一索引保证同日唯一；箱详情按角色过滤 claims/observations 并返回 allowedActions；前端 App 使用 useReducer 管理快照，写操作后重取列表、进度与详情；ObservationCard 在 409 时保留本地输入并提示刷新。
- 等价实现（04-verifier/equivalents/alt）：服务端所有写接口进入一条 Promise 串行队列，状态迁移用带 version 与状态条件的 UPDATE，未命中时再读当前行区分版本冲突与状态冲突，占用与同日唯一直接依赖唯一索引兜底；前端用 useState + 自定义乐观快照（先改本地 detail，再用服务端真值重取覆盖）。该实现通过同一套 16 项验收。
- 性能观察：GET /api/boxes 的响应头 X-Yanxia-Queries 给出该请求 SQL 次数；片区筛选列表为 4 次、完整 220 箱列表为 3 次。验收套件记录 7 次请求（evidence/reference-run.log 与 evidence/alt-run.log，中位 < 1.5 秒、最大 < 2.5 秒的宽松上限）；另对完整 220 箱列表做 9 次实测：参考解 SQL 3 次、中位 8.66ms、最大 90.47ms（首次冷启动），等价实现 SQL 3 次、中位 8.33ms、最大 23.43ms，见 evidence/perf-220.log。

## 证据文件（本仓库）

- evidence/reference-run.log：参考解全部套件的真实输出（含 API 11 项、回归 4 项、UI 1 项与性能记录）。
- evidence/alt-run.log：等价实现全部套件输出。
- evidence/regression-start.log、evidence/regression-reference.log：回归输出。
- evidence/feature-start.log：新功能套件在初始 workspace 上预期失败的输出。
- evidence/mutants.log：9 个变异体全部被捕获的摘要（含各自失败用例名）。
- evidence/package-check.log、evidence/env-check.log、evidence/smoke-start.log、evidence/reference-test.log、evidence/seed-digests.txt、evidence/alt-run.log、evidence/perf-220.log、evidence/clean-copy-run.log、evidence/anonymous-access.log。
- evidence/screenshots/：参考解 UI 流程的 7 张真实截图（游客详情、审批后、志愿者草稿、冲突保留输入、已退回、已核验、志愿者最终只读视图）。
- evidence/checks/ac-states.log：AC 与证据/命令的对照记录。

## 许可证与来源

- 代码 MIT；题面、文档、合成数据与 SVG 图形 CC BY 4.0。
- 详见 05-provenance/PROVENANCE.md、05-provenance/THIRD-PARTY-NOTICES.md 与 05-provenance/LICENSES/。
- 客户获得永久、全球、免费、非独占授权，可将全部内容用于 AI 模型训练与评测，并可改写加工与再分发。
