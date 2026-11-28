# 014 侧栏重设计 — 验证记录

被测版本为 `e9c3c5983835fcbb0a8ade3a4fb0dde74dda6da5` 加 `feat/sidebar-redesign` 工作区改动。安装包为 `test-results/sidebar-redesign/pi-sidebar-redesign.vsix`，SHA-256 为 `35c4e632c932521705275d57f48f3c72c72875ddfde5cdb685b2e59f201b0e18`。

## 对照与截图

在 VSCodium 1.143.17232 安装 VSIX，分别使用 Dark Modern 和 Light Modern 运行。`E2E-30` 通过拖动真实工作台分隔线获得 280、320 和 400 px 的 webview 宽度。三种宽度均能看到空态与底部输入区，整页保持在视口内。280 px 下验证添加菜单的鼠标、Enter 与 Escape 操作。320 px 下验证设置往返、发送与模型回复。长会话向上滚动时输入框仍在视口底部。

| 场景 | 本地证据 |
| --- | --- |
| 改版前深色 280 px 空态，输入区底部留白 227.25 px | `test-results/sidebar-redesign/baseline/E2E-30/dark-280-empty-sidebar.png` |
| 改版后深色 280 px 添加菜单 | `test-results/sidebar-redesign/verified/E2E-30/dark-280-menu-sidebar.png` |
| 改版后浅色 320 px 对话 | `test-results/sidebar-redesign/verified/E2E-30/light-320-sent-sidebar.png` |
| 三种状态并排预览 | `test-results/sidebar-redesign/preview.png` |
| 场景截图目录 | `test-results/sidebar-redesign/verified/E2E-30/steps.json` |

## 检查

- `npm run check`、`npm run lint`、`npm run format:check`、`bash scripts/check-docs.sh` 通过。`npm test` 通过 48 个文件共 160 项，输出见 `test-results/sidebar-redesign/tests.log`。
- 新增的输入区结构断言先在旧版失败。旧版 VSIX 的窄栏桌面用例也在布局断言失败。首轮候选包遇到桌面夹具发送 Enter 时缺少字符输入，补齐原生按钮的按键后，同一 VSIX 通过原断言。输出分别位于 `test-results/sidebar-redesign/red.log`、`baseline/desktop-run.log`、`candidate/E2E-30.log` 与 `verified/E2E-30.log`，后三项相对于 `test-results/sidebar-redesign/`。
- 桌面回归首轮 36 项中 33 项通过。3 项原有用例重复打开已独立显示的设置页，调整夹具后，与设置页回归一起复跑 4 项全部通过。失败与复跑日志分别见 `test-results/sidebar-redesign/verified/regression.log`、`test-results/sidebar-redesign/settings-recheck/recheck.log`。含 `E2E-30` 在内，共验证 37 个不同桌面场景。
