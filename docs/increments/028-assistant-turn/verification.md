# 多步助手回复验证

2026-12-02，Windows，pi-vscode 0.1.13 工作区构建。

| 用例 | 结果 | 本地证据 |
| --- | --- | --- |
| TURN-P01、TURN-02、LAUNCH-03 | 已复现旧底栏与管道退出码 0。新用例覆盖多个用户指令、每轮用量、工具数量、工作区相对路径和管道状态 23。 | `test-results/turn-red.json`、`test-results/turn-suite.json` |
| E2E-01、02、31、37 | 4 项通过。包括停止、历史恢复、300 tokens 单页脚、复制和窄栏工具明细。 | `test-results/e2e/2026-12-02T10-49-47.147Z-jJdbsh/verification.json` |
| 属性与项目检查 | 91 项属性测试通过，类型、依赖、格式、lint 和文档结构通过。 | `test-results/turn-property.json` |
| 全量测试 | 204 项通过、2 项跳过；DOC-02 发现 60 个既有历史证据链接缺失。 | `test-results/turn-suite.json` |

页脚验收按每条用户指令汇总。工具标题在行与折叠摘要中共用“动作 · 参数”，运行底栏显示数量。
