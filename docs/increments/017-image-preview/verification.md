# 017 图片附件预览卡片验收

## 本轮结果（2026-11-28）

被测版本：工作区基于 `3eb5ad6`（`dirty`，含本轮改动），运行在 Linux x64、Node v26.13.1、VSCodium 1.143.17232（E2E 使用 `/opt/vscodium-bin/codium`，开发模式加载扩展）。

| 检查 | 命令 | 结果 |
| :--- | :--- | :--- |
| 类型 | `npm run check` | 通过 |
| 静态检查 | `npm run lint` | 通过，0 warning |
| 格式 | `npm run format:check` | 通过 |
| 集成与属性 | `npm test` | 51 个文件、169 项测试全部通过 |
| 图片桌面用例 | `PI_E2E_EDITOR=/opt/vscodium-bin/codium npm run test:e2e -- -t 'E2E-22|E2E-23|E2E-24'` | 3 项通过 |
| 全量桌面回归 | `PI_E2E_EDITOR=/opt/vscodium-bin/codium npm run test:e2e` | 19 个文件、44 项通过 |
| 文档结构 | `bash scripts/check-docs.sh` | 通过 |

## 用例与证据

| 用例 | 覆盖 | 证据 |
| :--- | :--- | :--- |
| `IMAGE-04`（`tests/integration/imageAttachments.test.ts`） | 文件图片预览返回原字节，文件更新后重新读取，删除后返回「文件已删除」，未知标识返回「引用已失效」 | `npm test` 日志 |
| `PASTE-01`（`tests/integration/clipboardScreenshots.test.ts`） | 剪贴板预览与粘贴快照一致，调用方改字节不影响结果 | `npm test` 日志 |
| `IMAGE-VIEW`（`tests/integration/composer.test.ts`） | 恢复的图片引用渲染为卡片，保留文件名和「移除引用 <标签>」 | `npm test` 日志 |
| `IMAGE-P03`（`tests/property/imageAttachments.test.ts`） | 缩略图只跟随仍存在的图片引用，换图、移除、切换作用域和成功回执后释放 | `npm test` 日志 |
| `E2E-22`、`E2E-23`、`E2E-24` | 选择、替换、重开侧栏后缩略图实际加载；移除后卡片消失 | `test-results/e2e/2026-11-28T13-13-54.842Z-Z8brbw/E2E-22/`、`E2E-23/`、`E2E-24/`（`steps.json`、`screen.png`、`model-request.json`） |
| 全量 E2E | 侧栏布局、引用消息、会话恢复、写入审批等回归 | `test-results/e2e/2026-11-28T13-13-54.842Z-Z8brbw/verification.json` |

定向图片用例的报告在 `test-results/e2e/2026-11-28T13-12-53.177Z-YIGWHs/`。

## 说明

- 桌面用例通过开发模式加载工作区扩展，没有生成 VSIX；本轮未修改打包清单，`media/` 与新增图标会按现有规则进入安装包。
- 运行 E2E 时需把 `PI_E2E_EDITOR` 指向 Electron 可执行文件（本机为 `/opt/vscodium-bin/codium`）。`/usr/bin/codium` 是启动器脚本，会拉起后台实例后立刻以 0 退出，导致「编辑器提前退出」。
- 未加复制图片、另存为和「更多」按钮：另存为需要新增宿主写文件接口，图片剪贴板写入在 Webview 中不可靠。如需这两个操作，另开增量实现。
