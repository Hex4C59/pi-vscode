# 在已就绪的空会话中继续草稿 — 技术方案

## Technical Context

- 既有代码库中，React 侧栏通过 `src/contracts/sidebar.ts` 和 `src/host/vscode/chatBridge.ts` 向 `ChatSession` 请求新建。`src/host/pi/piAgent.ts` 通过 JSONL RPC 调用 Pi 的 `get_state`、`get_entries` 和 `new_session`。
- 仓库约束要求会话层决定操作是否可用，宿主负责 RPC 和文件系统边界。会话恢复、新建、权限初始化分别对应可靠性清单 R-04、R-08、R-16。
- 本次增量给顶栏和「更多」两种新建意图，并为顶栏复用记录点击到可发送的耗时。0.1.11 的本机 RPC 和分段计时见 [spec.md](spec.md)。

## Constitution Check

- Webview 只表达用户选择。会话资格由当前 Pi 连接确认，文件是否存在由宿主探测。复用判断只在本次请求内有效，沿用现有会话目标的持久化格式。
- 实现阶段先在原路径记录失败用例，再运行集成和属性回归。用真实桌面检查焦点、可发送状态和延迟返回。代码、测试和验收由维护者执行。

## Architecture & Module Breakdown

1. `src/webview/chatApp.tsx` 将顶栏「＋」的焦点移到 `#prompt`，发出允许复用的请求。「更多 → 新建独立会话」发出强制新建请求。两处沿用 `SessionPicker` 的会话操作权限。
2. `src/session/chatSession.ts` 先检查当前连接是否允许管理会话。只有允许复用、目标为当前 ID、无名、无侧栏记录且无插件待应用的候选，才读取 Pi 状态和整棵历史。读取结束时再核对连接、ID、待答请求、运行状态、文件和待应用标记。资格全部成立就结束操作，草稿由现有编辑器继续持有。
3. 可管理但不符合资格的会话与显式新建均调用现有 `AgentConnection.newSession()`。由 Pi 运行切换钩子、资源重载及权限初始化。`ChatSession` 保留新建前的目标，等待身份和历史同步完成后发布新快照。`returnToSession` 继续按本次新建操作的编号接回原目标。

## Data Model（如适用）

| 证据 | 确认方法 |
| --- | --- |
| 空闲且无消息 | `get_state` 须返回当前 `sessionId`、无 `sessionName`、`messageCount` 和 `pendingMessageCount` 均为 0，`isStreaming` 和 `isCompacting` 均为 `false`。适配层以 `AgentState.idleWithoutMessages` 表达这一组计数和运行标记。 |
| 只有初始设置 | 在 `piAgent.ts` 将条目映射成侧栏消息之前，检查 `get_entries` 的全部原始条目，包括非当前分支。空树或仅含 Pi 初始写入的 `model_change`、`thinking_level_change` 时，`AgentHistory.initialSettingsOnly` 才为真。`custom`、`label`、摘要及未知条目均保留其「已有状态」含义。 |
| 未落盘 | 结合当前会话目标、Pi 报告的 `sessionFile` 和宿主的 `fileExists`。预分配路径可以指向尚不存在的文件。已存在的文件，即使大小为零，也走普通新建。 |
| 正在新建 | 只有实际请求 `new_session` 时才发布 `pendingNewSessionId`，保存该请求对应的原目标。复用核对期间可编辑草稿，成功复用时当前 ID、权限和编辑器内容继续有效。 |

## API / Interface Contracts（如适用）

| 入口 | 内部消息 | 宿主行为 |
| --- | --- | --- |
| 顶栏「＋」 | `{ type: "new_session", reuseEmpty: true }` | `ChatSession.newSession(true)` 在空闲操作中核对资格。确认复用时发往 Pi 的 `new_session` 为零次，否则在仍可管理时进入普通新建。 |
| 更多 → 新建独立会话 | `{ type: "new_session" }` | 默认调用 `ChatSession.newSession(false)`，直接进入普通新建。只接受 Pi 确认的身份和实际生效的权限。 |
| 等待中返回 | `{ type: "return_to_session", creationId }` | 只响应当前挂起操作的编号。接回原会话后丢弃旧连接的迟到回执，保留已编辑的草稿。 |

## Key Technical Decisions

| 决策 | 理由与替代方案的局限 |
| --- | --- |
| 点击时读取 Pi 的完整历史 | 侧栏只展示选中分支的部分条目。即使页面空白、消息数为零，插件仍可能留下自定义状态。 |
| 在调用 `new_session` 之前决定是否复用 | 复用沿用当前会话已经初始化的权限。真正新建仍经过原有沙盒和插件生命周期，缓存上个会话的权限结果会跳过本次初始化。 |
| E2E-38 用同一单调时钟测量点击和操作完成 | 写入非空草稿后开始监听顶栏点击，等本次操作的宿主状态经历 `working` 并回到 `idle`，在页面更新后核对原 ID、焦点、草稿和发送按钮。仅观察到焦点会把宿主核对所花的时间漏掉。 |

## Risks & Open Items

- 读状态期间若会话开始运行、出现待答请求或连接已切换，应以最新会话状态限制操作。字段不足以证明可复用而连接仍可管理时走普通新建。RPC 断连沿用现有错误和重连处理。
- E2E-35 先发送一轮对话，再用 `tests/fixtures/session-core/holdNewSession.ts` 阻塞真实新建并验证返回。E2E-38 在独立桌面记录复用耗时，并用已有对话的新建和空会话的显式新建核对新 ID。
- 0.1.12 的 E2E-38 在隔离的 VSCodium 中实测 11.7 ms，保留了原会话 ID。日常配置的命令计时与桌面点击计时见[安装版验收](verification.md)。
