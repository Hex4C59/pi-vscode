# 写入前 Diff 与审批 — 技术方案

## Technical Context

| 项目 | 约定与来源 |
| --- | --- |
| Pi 运行时 | 随包 Pi `1.6.0`，用公开的 `createEditToolDefinition`、`createWriteToolDefinition` 和可替换的文件操作生成真正的写入内容。 |
| VS Code | 现有 Webview 宿主及 `TextDocumentContentProvider`、`vscode.diff`。 |
| 验证 | Vitest、fast-check、真实 Pi 和回环模型的桌面 E2E。 [需求契约](spec.md) |

## Constitution Check

- 在测试工作区复现未审批就写入，先保存红灯再实现。生成合法的文件变化、审批结果和请求时序，检查预览绑定与写入结果。 [属性测试规则](../../verification/reliability-checklist.md#属性测试)
- `session/` 不依赖 Pi、VS Code 或 Node。Pi 文件操作、会话待答状态和 VS Code 预览分别归各自模块。新文件以中文用途行开头。
- 助手输出保持原有净化规则。预览正文以只读文档显示，页面获得请求 ID 和路径等显示字段。 [当前架构](../../../ARCHITECTURE.md)

## Architecture & Module Breakdown

启动侧栏 RPC 时用 `--extension` 加载随包审批扩展。扩展在当前 RPC 会话注册带审批的内置 `edit` 和 `write`，保留 Pi 的工具参数、编辑匹配与同目标的写入队列。通过现有 `confirm` 将这次预览交给宿主，确认后用文件当前字节重新检验预览。

| 路径 | 职责 |
| --- | --- |
| `src/host/pi/writeApproval.ts` | 从 Pi 工具操作捕获原文和拟写入的内容。确认后核对磁盘，原文变化时重新运行工具生成新预览。批准创建后再创建父目录。 |
| `src/host/pi/piLauncher.ts`、`piAgent.ts` | 加载审批入口。RPC 适配器检查加载标记，识别保留的确认标题并校验预览字段。 |
| `src/session/chatSession.ts` | 保留待答请求和预览，按当前 ID 查阅或应答。工具结束、停止或断开时清理。 |
| `src/host/vscode/chatBridge.ts`、`changePreview.ts` | 将有效请求的原文和拟写文本注册成只读文档，打开 VS Code Diff。 |
| `src/webview/dialogView.tsx` | 显示文件审批操作，报告原文件已变化，沿用原请求应答通道。 |

## Data Model（如适用）

审批预览记录工具调用 ID、`edit` 或 `write`、工具解析的实际路径、原文、拟写内容和重新确认标记。原文 `null` 表示文件尚不存在。每次确认由 Pi 生成独立请求 ID，原文与拟写内容只在当前待答项和已打开的只读文档中持有。

## API / Interface Contracts（如适用）

- Pi 用带保留标题的 `extension_ui_request` / `confirm` 传递 JSON 预览。Pi 适配器验证后转成 `write_approval`；应答沿用原 ID 和 `confirmed` 布尔值或 `cancelled`。普通的第三方确认沿用原有格式。 [随包协议](../../../node_modules/@earendil-works/pi-coding-agent/docs/rpc-extension-ui.md)
- 页面发 `open_write_preview { id }`。宿主从会话取得当前预览。批准和拒绝沿用 `dialog { id, value }`。页面快照只传审批卡所需的显示字段。
- 重新确认时，批准后的文件应等于新 Diff 中的拟写内容。被替换或失效的预览 ID 不能用于打开 Diff 或回应后续请求。

## Key Technical Decisions

- **保留原生工具计算。** 用 Pi 原生工具定义的操作接口捕获实际读写内容。`tool_call` 发生在 Pi 的并行执行之前，此时的预览可能早于同一路径上排队的其他工具。由工具执行阶段生成能复用 Pi 的匹配、换行处理和写入队列。
- **变化后重新计算。** 批准后的字节核对失败就退出当前尝试。原生 `edit` 从新的原文重新匹配，若匹配无效则报告 Pi 的工具错误。`write` 使用同一写入内容和新的原文重新确认。
- **从当前请求生成只读 Diff。** 宿主以请求 ID 和原文、拟写文档两个 URI 表示一次预览。文件路径来自 Pi 当前待答请求。两边分别展示当次快照，工作区文件由 Pi 工具写入。

## Risks & Open Items

| 风险 | 验证 |
| --- | --- |
| 工作区内容在用户等待时改变。 | 在真实桌面审批期间改写磁盘，检查旧批准之后的磁盘、第二份预览和最终内容。属性用例生成多种文本并确认宿主打开当前请求对应的两份内容。 |
| 侧栏重开、停止、请求迟到混淆待答项。 | 通过公开会话和桥接接口验证原请求仍可查看，确认结束后的 ID 已失效并单次应答。 |
| 发布包中审批扩展无法加载。 | 核对包内入口并在隔离配置运行 VSIX 桌面用例。RPC 就绪时检查扩展标记。 |
