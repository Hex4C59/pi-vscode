# 018 Pi 插件设置验收

## 本轮结果（2026-11-29）

被测版本：工作区基于 `cda4a7f`（`dirty`，含本轮改动），运行在 Linux x64、Node v26.13.1、VSCodium 1.143.17232（E2E 使用 `/opt/vscodium-bin/codium`，开发模式加载扩展）。

| 检查 | 命令 | 结果 |
| :--- | :--- | :--- |
| 类型 | `npm run check` | 通过 |
| 静态检查 | `npm run lint` | 通过，0 warning |
| 格式 | `npm run format:check` | 通过 |
| 集成与属性 | `npm test` | 52 个文件、173 项测试全部通过 |
| 插件桌面用例 | `PI_E2E_EDITOR=/opt/vscodium-bin/codium npm run test:e2e -- -t 'E2E-12'` | 修复后 1 项通过 |
| 全量桌面回归 | `PI_E2E_EDITOR=/opt/vscodium-bin/codium npm run test:e2e` | 20 个文件、44 项通过 |
| 安装包核对 | `npm_config_cache=/tmp/pi-npm-cache npm exec --yes --package @vscode/vsce -- vsce package --out out/pi-vscode-0.0.3.vsix` | 打包成功；包内含 `media/icons/refresh-cw.svg`、`out/piPluginsWorker.mjs` 和版本 0.0.3 |
| 文档结构 | `bash scripts/check-docs.sh` | 通过 |

安装包 `out/pi-vscode-0.0.3.vsix` 的 SHA-256 为 `06aace5379a6e54518b6252738006e58adbba5c3cba064ae4ab0b698872d9470`。

## 用例与证据

| 用例 | 覆盖 | 证据 |
| :--- | :--- | :--- |
| `PLUGINS-01`～`PLUGINS-04`（`tests/integration/piPlugins.test.ts`） | 用户级与项目级清单；安装和移除同时携带来源与作用域；无工作区拒绝项目级写入；失败后可重试；写操作串行 | `npm test` 日志 |
| `HOST-01`（`tests/integration/chatHost.test.ts`） | 插件消息校验、来源去空白、安装参数传给服务、结果按 `requestId` 回给发起页面 | `npm test` 日志 |
| `SETTINGS-VIEW`（`tests/integration/webviewComponents.test.ts`） | 设置页显示来源、作用域、安装路径和过滤标记；加载和失败态；模型与档位控件已移除 | `npm test` 日志 |
| `E2E-12`（`tests/e2e/pluginSettings.test.ts`） | 实际 Pi 设置中的两级清单；280、320、400 px 无横向溢出；安装用户级插件；移除项目级与用户级本地插件；更新全部并返回对话 | `test-results/e2e/2026-11-29T05-25-54.344Z-jV6LZT/E2E-12/`（`steps.json`、`plugins-280.png`、`plugins-managed.png`、`screen.png`） |
| 全量 E2E | 侧栏、会话、审批、权限、引用、图片、命令和布局回归 | `test-results/e2e/2026-11-29T05-25-54.344Z-jV6LZT/verification.json` |

## 红灯与修复

- 第一次 E2E-12：安装直接把本地路径交给 Pi，清单来源被归一化为相对路径，测试仍按绝对路径查找，等待超时。证据在 `test-results/e2e/2026-11-29T05-21-17.789Z-EUJAzH/`。修正测试按作用域基准目录解析来源，并把项目 fixture 放到 `.pi/project-plugin`。
- 第二次 E2E-12：移除项目级本地插件返回「未找到要移除的 Pi 插件」。复现确认 Pi 把本地来源按作用域目录（项目为 `.pi`，用户为 `agentDir`）保存为相对路径，移除时却按当前项目解析。证据在 `test-results/e2e/2026-11-29T05-22-18.609Z-VCY9JA/`。
- 修复在 `src/host/pi/piPluginsWorker.ts`：移除本地来源前还原成作用域基准目录下的绝对路径；npm、git 等来源保持原样。E2E-12 增加移除用户级本地插件的步骤，定向用例和全量回归均通过。

## 说明

- 桌面用例通过开发模式加载工作区扩展，安装包只核对文件清单和版本，未在干净编辑器里安装 0.0.3 VSIX 复跑全量用例。
- 插件安装、移除与更新使用 Pi SDK 的 `DefaultPackageManager` 和真实 Pi 配置目录；测试会写入隔离的 `agentDir` 和当前项目 `.pi/settings.json`。
- 变更只影响后端设置页与宿主插件服务；输入区模型面板仍沿用 `E2E-32`，未改验收规则。
