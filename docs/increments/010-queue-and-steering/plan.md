# 队列与插话 — 技术方案

## Technical Context

| 环境 | 约定与来源 |
| --- | --- |
| RPC 命令 | 随包 Pi `1.6.0` 提供 `steer`、`follow_up`、`clear_queue`、`abort`。`steer` 在当前助手轮次结束、工具执行完后、下一次模型调用前投递；`follow_up` 等本轮没有更多工具和插话时投递。`clear_queue` 返回 `{ steering, followUp }` 文本，`abort` 在队列仍有内容时会继续处理。定义见 Pi 的 `docs/rpc-commands.md`。 |
| 队列事件 | `queue_update { steering, followUp }` 携带当前队列的完整内容，是 `JsonAgentSessionEvent` 的成员。定义见 Pi 的 `docs/json.md` 与 `dist/core/agent-session.d.ts`。 |
| 会话层 | 002 起的 `ChatSession` 已管理阶段、轮次、提问接受门闩和连接身份比较；`submitPrompt` 用 `deferred` 先占住接受流程。 [会话](../../../src/session/chatSession.ts) |
| 附件 | 008/009 的 `attachments.preparePrompt` 返回 `PreparedPrompt`，`steer` 和 `follow_up` 接受同样的 `images`。 [附件](../../../src/host/vscode/attachments.ts) |
| 验证 | Vitest、fast-check、真实 VSCodium、真实 Pi `1.6.0` 与回环模型。 [需求契约](spec.md) |

## Constitution Check

- 变更涉及状态时序，先从协议和已确认的需求写出属性，放 `tests/property/queueSession.test.ts`，先红后绿。
- 不写兼容分支：`stop()` 的语义直接改为「停止全部」，不保留只中止的旧路径；契约里新增字段与动作，不复用含义不同的旧名。
- 队列的唯一事实来源是 Pi；宿主只缓存事件给的最新值。
- 不新增依赖，队列显示沿用现有 React 组件与 `media/chat.css`。

## Architecture & Module Breakdown

端口新增两个运行中提交方法和一个清空方法，事件新增 `queue_update`。会话层按当前阶段选择普通提问或运行中提交，把 Pi 的队列缓存进状态，并在停止时先清空队列、再中止，把取回的文本作为「追加草稿」消息发给页面。页面按消息追加草稿并保留原引用，输入区在运行中显示「插话／追加」模式与队列列表。

| 路径 | 职责 |
| --- | --- |
| `src/session/agentPort.ts` | 声明 `AgentQueue`、`queue_update` 事件，以及 `steer`、`followUp`、`clearQueue` 方法。 |
| `src/host/pi/piAgent.ts` | 把三个命令映射成 RPC 请求，把 `queue_update` 转成端口事件。 |
| `src/session/chatSession.ts` | 运行中提交的分流、队列缓存、`agent_settled` 与断开的清空、停止全部的调用顺序、草稿回填。 |
| `src/contracts/sidebar.ts` | `SidebarStatus.queue`、`actions.canEnqueue`、`prompt.mode`、`draft_append`。 |
| `src/host/vscode/chatBridge.ts` | 校验 `mode`，把它传给会话的提交入口。 |
| `src/webview/sidebarState.ts` | `draft_append` 追加草稿并推进版本，保留引用。 |
| `src/webview/chatApp.tsx`、`composer.tsx` | 运行中的模式切换、提交按钮文案、队列列表。 |
| `media/chat.css` | 队列列表与模式按钮的样式。 |

## Data Model（如适用）

- `AgentQueue = { steering: string[]; followUp: string[] }`，字段与 Pi 的 `queue_update` 同名同义。
- `SessionStatus.queue?: AgentQueue`。空队列时省略字段，页面据此隐藏列表。
- `SessionActions.canEnqueue: boolean`，只在 `phase === "running"` 时为真，与 `canStop` 同源。
- 页面不保存队列副本，直接渲染 `status.queue`。宿主的副本只在 `queue_update`、`agent_settled`、会话切换和断开时改变。
- 草稿回填不携带引用：`draft_append` 只追加文字，页面保留当前引用和引用范围。

## API / Interface Contracts（如适用）

端口：

```ts
steer(text: string, images?: AgentImage[]): Promise<PromptDisposition>;
followUp(text: string, images?: AgentImage[]): Promise<PromptDisposition>;
clearQueue(): Promise<AgentQueue>;
```

事件：`{ type: "queue_update"; queue: AgentQueue }`。

页面消息：

- `prompt { requestId, text, referenceIds, mode?: "steer" | "follow_up" }`。省略 `mode` 表示普通提问。
- `draft_append { text }`。页面把 `text` 接在当前草稿后，用两个换行分隔，推进草稿版本，保留引用。
- `stop` 的语义改为停止本轮全部工作，包括未投递的队列。

错误：Pi 拒绝运行中提交时，`prompt_result` 为 `accepted: false`，会话记录一条错误，草稿与引用保留。

## Key Technical Decisions

- **用独立的 `steer`／`follow_up` 命令，不用 `prompt.streamingBehavior`。**
  **理由**：两个入口的语义在协议里分开，会话层能按用户选择直接发送，`disposition` 仍是 `queued`／`handled`。
  **放弃的替代方案**：`prompt` 加 `streamingBehavior` 需要会话层先猜本轮是否在流式，且把「提问」和「排队」放在同一条命令里，失败原因不够具体。

- **队列内容只从 `queue_update` 取，不在宿主拼接。**
  **理由**：Pi 可能合并、改写或淘汰队列项，宿主自行追加会与真实队列不一致。
  **放弃的替代方案**：本地维护数组并在提交时 push，简单但无法反映扩展或 Pi 自己的变更。

- **停止全部先 `clear_queue` 再 `abort`。**
  **理由**：Pi 文档说明 `abort` 会继续执行仍在队列里的消息，先清空才能真的停下。
  **放弃的替代方案**：只发 `abort`，会让追加消息在本轮中止后继续跑。

- **取回的文本用 `draft_append` 追加，不覆盖草稿。**
  **理由**：草稿和引用由页面持有，宿主拿不到当前文字；用户可能在等待期间继续写。
  **放弃的替代方案**：宿主保存草稿副本，需要重复页面的版本规则。

- **运行中提交复用 `prompt` 消息并加 `mode`。**
  **理由**：附件准备、`prompt_result` 匹配和草稿清空规则完全一致，新增消息类型会让页面重复一套等待与回执。
  **放弃的替代方案**：单独的 `queue_prompt` 消息，契约和 reducer 都要复制。

- **默认模式是「插话」。**
  **理由**：运行中最常见的动作是改变方向；「追加」是明确的后续任务。

## Risks & Open Items

| 风险 | 缓解 |
| --- | --- |
| 附件准备期间本轮结束，`steer` 到达时 Pi 已空闲并拒绝。 | 提交时按当时阶段选命令；Pi 的拒绝显示为 `prompt_result` 失败，草稿与引用保留。属性测试生成运行中提交与 `agent_settled` 的交错。 |
| `queue_update` 迟到或来自旧连接，覆盖新会话的队列。 | 会话层只在连接身份匹配时接受事件；切换会话与断开清空副本。属性测试覆盖旧连接事件。 |
| 停止期间仍有插话提交，`clear_queue` 与 `steer` 竞争。 | `stopping` 阶段直接拒绝运行中提交；停止先结算提问接受，再清队列、再中止。属性测试断言调用顺序。 |
| `clear_queue` 失败时中止也被跳过。 | 停止路径只有连接已断才提前返回；`clear_queue` 的错误按命令失败记录，随后仍尝试 `abort`，避免留下运行中的进程。 |
