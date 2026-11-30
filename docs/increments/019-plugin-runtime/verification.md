# 增量 019 验证

Windows x64、VSCodium、扩展 0.0.4，本次源码基于 `69f1f9d` 的工作区修改。

| 用例 | 结果与证据 |
| --- | --- |
| 插件变更标记与重新连接、状态和组件按键覆盖或清除 | `test-results/019/red.log` 记录原实现的两项失败。`green.log` 记录实现后的两项通过。 |
| 属性测试 | 80 项通过，见 `test-results/019/property.log`。 |
| 完整集成与属性测试 | 169 项通过、3 项失败、2 项跳过。原 Windows 基线的两项路径判断和 RPC 临时目录清理仍失败，见 `test-results/019/full-tests.log`。 |
| E2E-34 | 在独立 VSCodium 配置安装 VSIX，添加本地 Pi 包，点击应用。看到 `/sample-review`、插件状态文字及原样显示的文本组件，会话 ID 和草稿保留。见 `test-results/e2e/2026-11-29T08-12-41.188Z-i05AAN/verification.json` 和同目录 `E2E-34/screen.png`。 |
| 系统安装 | VSCodium CLI 确认 `hex4c59.pi-vscode@0.0.4`。安装包在 `out/pi-vscode-0.0.4.vsix`。 |
