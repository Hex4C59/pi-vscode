# 工具权限模式 — 技术方案

## Technical Context

- 既有代码库：TypeScript、React、VS Code Webview；`ChatSession` 管理持久会话，`PiLauncher` 启动随包 Pi `1.6.0`。
- 既有代码库：`writeApproval.ts` 覆盖内置 `edit`、`write`，在实际写入处确认并复核原文；`writeApprovalProtocol.ts` 解析预览。
- 本次新增：统一的 `tool_call` 权限扩展、权限确认协议、输入区模式选择及串行重连。
- 需求来源：[spec.md](spec.md)；Pi 接口来源：随包 `dist/core/extensions/types.d.ts`、`dist/core/agent-session.js`、`dist/modes/rpc/rpc-mode.js`。

## Constitution Check

- 会话层使用普通数据；Pi 类型与启动配置留在 `host/pi/`，页面只读侧栏契约。
- 先添加并运行失败测试，再改实现；对权限决策、失效审批和重启顺序增加属性测试，保留 seed、path 和失败证据。
- 仅处理子进程、外部文件和消息解析的错误。类与公开方法用中文用途注释。
- 用统一权限扩展替代旧写入审批入口，删除旧就绪字段和构建入口，保留仍被使用的 Diff 协议。
- 不新增或重画架构图；更新文字职责与用户路径。运行文档结构检查、静态检查、完整测试和适用的真实 Pi 桌面与 VSIX 验证。

## Architecture & Module Breakdown

`toolPermissions.ts` 接管旧审批扩展入口，在 `tool_call` 根据模式和工具来源放行、阻止或确认。确认模式下内置文件工具只在实际写入处弹出 Diff 审批，避免重复询问；自动和只读模式不覆盖原生文件工具。`ChatSession` 在空闲时保存所选模式，等待旧连接退出，再按当前文件或会话 ID 创建新连接，以 Pi 报告的模式标记生效。

| 模块 | 本次职责 |
| --- | --- |
| `session/agentPort.ts` | 声明权限模式、Pi 生效值与通用工具审批数据。 |
| `session/chatSession.ts` | 持有所选/生效模式，串行重连；按调用 ID 清理工具审批。 |
| `host/pi/toolPermissions.ts` | 工具来源识别、只读限制、通用确认与原有文件预览审批。 |
| `host/pi/toolPermissionsProtocol.ts` | 模式环境变量、就绪状态和通用审批的编解码边界。 |
| `host/pi/piLauncher.ts`、`piAgent.ts` | 传模式、加载权限扩展、确认就绪及应答映射。 |
| `host/vscode/chatBridge.ts`、`extension.ts` | 校验页面选择，按工作区持久保存并传给会话。 |
| `contracts/sidebar.ts`、`webview/permissionPicker.tsx` | 页面状态、模式动作与输入区选择器。 |
| `webview/dialogView.tsx` | 显示工具名、调用参数、允许/拒绝按钮。 |

## Data Model（如适用）

- `ToolPermissionMode = "read_only" | "confirm" | "auto"`，默认 `confirm`。
- 会话/页面 `permissions = { selected: ToolPermissionMode; applied?: ToolPermissionMode }`；断开时清除 applied。
- `AgentToolApproval = { callId: string; tool: string; input: string }`，`input` 是格式化后的 JSON 文本。
- 工具审批在宿主保存调用 ID，页面只收到展示字段与请求 ID。完成、停止、断开或轮次收尾使请求失效。
- 工作区状态单独保存所选模式；会话目标继续复用现有 file/id 规则，空会话不落入 `--continue`。

## API / Interface Contracts（如适用）

- `openPort(target, permissionMode)`：每次新连接使用当次选择。
- `ChatSession.setPermissionMode(mode): Promise<void>`：只允许空闲且无待答项；同模式不重启；忙时拒绝。保存选择、清除生效值、等待退出、重新连接并重建历史。重启前保存当前模型和推理档位，在新连接中核对并恢复后才开放操作，覆盖尚未落盘的空会话。
- `WebviewToHost: { type: "set_permission_mode"; mode }`：宿主只接受三个合法值；失败通过现有会话错误条目显示。
- `PiLaunch.permissionMode?`：受管启动必须确认权限扩展的就绪状态与期望模式一致；普通测试用启动可不指定。
- 子进程环境 `PI_VSCODE_PERMISSION_MODE`；就绪事件 `setStatus` 的专用 key 携带生效模式。不是 Pi 项目信任参数。
- `confirm` 的专用标题和 JSON 消息携带 `AgentToolApproval`；格式错误立即取消。`ctx.signal` 传给确认等待。停止时先撤下工具审批卡，清空队列，发出 `abort` 后才交付工具确认的取消；普通扩展对话框仍先取消，以解除尚未结算的扩展命令。

## Key Technical Decisions

- **决策**：只读只信任来源为内置的 `read`、`grep`、`find`、`ls`。
  **理由**：工具名和作者的只读提示无法证明第三方工具的行为；同名覆盖仍需确认或阻止。
  **放弃的替代方案及原因**：不根据 Shell 文本推断只读，也不允许第三方通过名称或 annotation 绕过权限。
- **决策**：在 Pi 的 `tool_call` 拦截内置、扩展及经 `ctx.executeTool` 发起的嵌套调用。
  **理由**：这是 Pi 的统一工具执行入口。文件写入预览仍放在实际写入处，保持外部文件变化后的重新确认。
  **放弃的替代方案及原因**：宿主收到工具事件后再阻止已经太晚；完全重写工具执行会破坏 Pi 工具行为。
- **决策**：通过重启应用模式，选择器仅在空闲时启用。
  **理由**：Pi 没有修改权限模式的 RPC；重启能固定当前连接的权限，避免正在批准的调用中途改变策略。
  **放弃的替代方案及原因**：不添加侧面写配置文件的热更新通道，也不在运行期间自动替换模式。

## Risks & Open Items

- Pi 扩展直接使用 fs、spawn 或工具对象 execute 不经过工具管线，不属于本模式约束；README 和需求明确范围。
- Pi 不发送确认取消通知；通用审批关联调用 ID，在工具结束、轮次收尾与断开时删除，重复或迟到回答不发回 Pi。
- 同名注册会改变来源。每次钩子读取实际工具来源；本扩展覆盖的文件工具单独识别，不能误认为第三方同名工具。
- 第三方钩子可修改工具参数；本功能遵循 Pi 扩展执行约定，不承诺隔离不受信任的扩展代码。内置文件预览继续校验实际写入内容。
- Pi 并行批次先逐项审批再执行，过早取消最后一个审批可能让先前批准的工具开始执行。工具审批在停止时从页面移除并暂存，直到发出 `abort` 才取消；停止过程中到达的工具审批同样暂存。`PERMISSION-06` 与 `E2E-26` 核对这个顺序和文件结果。
- 重启失败保留所选模式、会话目标和最近记录，标记离线，重连后再标记生效；属性测试检查旧连接不能覆盖新状态。
- 无 OPEN 项。
