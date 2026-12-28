# 第三方依赖与许可证

以下依赖仅作为运行时、构建或验收工具，不随本仓库再分发其源码；完整传递依赖与版本见根目录 package-lock.json，各依赖许可证文本随 npm 包安装在其目录内。

| 包 | 版本 | 用途 | 许可证 |
| --- | --- | --- | --- |
| express | 4.21.2 | Node HTTP 服务与路由 | MIT |
| react | 18.3.1 | 前端视图库 | MIT |
| react-dom | 18.3.1 | 浏览器渲染 | MIT |
| vite | 5.4.21 | 前端构建 | MIT |
| @vitejs/plugin-react | 4.3.4 | Vite 的 React 插件 | MIT |
| playwright | 1.66.1 | 验收浏览器自动化（仅 04-verifier 使用） | Apache-2.0 |

其他说明：

- SQLite 访问使用 Node.js 内置的 node:sqlite 模块，不引入额外原生依赖。
- 浏览器由验收脚本调用本机 Playwright 缓存的 Chromium（或环境变量 YANXIA_CHROME 指定）；浏览器二进制不随仓库分发。
- 界面字体仅使用操作系统自带字体回退，无内置或下载字体。
- 页面与图形均由手写 JSX、CSS 与 SVG 组成，无第三方 UI 库、无图片素材。

各传递依赖的许可证以 node_modules 内 LICENSE 文件与 package-lock.json 为准；所有直接依赖均为 MIT 或 Apache-2.0，允许商业使用、修改与再分发。
