# 回复代码块安装版验收

Windows x64 上的 VSCodium 1.143.17232 已安装 `hex4c59.pi-vscode@0.1.10`。在独立配置中测完 VSIX 后，以 SHA-256 核对同一个文件，再安装到日常使用的配置。[安装记录](../../../test-results/021/installed.log)

- 安装包为 `out/pi-vscode-0.1.10.vsix`，SHA-256 为 `2857098a4ca31773e14bc83d62062a78334e765ece775199eed81e2239cf89ba`。
- 构建基于 `69f1f9deff9de62fd55d2ab09452f6589df301c8` 及工作区修改。VSIX 中已核对宿主、Webview 脚本、代码块样式和 Pi CLI。

## 安装版实测

| 用例 | 操作与结果 | 证据 |
| --- | --- | --- |
| E2E-36 · AC-01 | 在 320 px 侧栏查看流式 Python 回复。Light Modern 和 One Dark Pro 都显示语言名，关键字、字符串、注释、数字各自着色。块内文字背景透明，长行只在代码区横向滚动。 | [浅色截图](../../../test-results/e2e/2026-11-29T16-15-47.402Z-650GuX/E2E-36/light.png) · [深色截图](../../../test-results/e2e/2026-11-29T16-15-47.402Z-650GuX/E2E-36/dark.png) |
| E2E-36 · AC-02 | 23 行代码预览前 16 行。折叠时点击复制，经系统剪贴板实际粘贴进草稿，正文与 23 行原文逐字一致。展开、收起、重载后从历史重新展开均通过。 | [桌面用例报告](../../../test-results/e2e/2026-11-29T16-15-47.402Z-650GuX/verification.json) |
| E2E-36、E2E-01、LINK-01 · AC-03 | 引用中的未知语言保留标签和实体原文。行内代码和加粗正文正常显示，远程图片被过滤，点击工作区文件链接能打开对应文件。 | [正文与链接回归](../../../test-results/e2e/2026-11-29T16-41-21.840Z-6t3ll5/verification.json) |

## 自动检查

`npm run check`、`npm run lint`、`npm run format:check` 和 `bash scripts/check-docs.sh` 通过。`npm test` 共 177 项通过、2 项跳过。其中属性测试单独运行 82 项通过，`CODE-P01` 生成 300 组不同缩进、空行、标签、实体和语言的预览输入。[完整测试](../../../test-results/021/final-suite.log) · [属性测试](../../../test-results/021/property.log)

## 复现和修正

- 0.1.9 能收到同一段回复，测试期待的两个可交互代码块实际为零。原实现的代码围栏沿用行内代码底色，语言类名在 Markdown 净化时丢失。[旧版复现](../../../test-results/e2e/2026-11-29T15-21-12.216Z-4gDYLb/verification.json)
- 首次使用 Webview 的剪贴板 API 时按钮提示成功，但实际粘贴内容为空。最终版本通过宿主调用 `vscode.env.clipboard.writeText`，收到写入结果后再显示反馈。通过实际按键粘贴核对了完整内容。[首次粘贴失败记录](../../../test-results/code-block-desktop.log)
- Windows 全量测试首次遇到文件归属断言和 RPC 测试临时目录清理失败。测试夹具改用系统路径分隔符，清理前等待子进程退出，重跑通过。[修正前测试记录](../../../test-results/code-block-suite.log)
