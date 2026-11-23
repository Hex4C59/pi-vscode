# 会话核心与持久恢复 — 技术方案

## Technical Context

| 来源 | 已核对的事实与本次用法 |
| --- | --- |
| 既有代码 | 扩展宿主使用 TypeScript、Node.js 22.19+ 和 VS Code 1.106+。构建入口仍是 `src/extension.ts` 和 `src/webview.ts`，宿主与页面分别打包为 `out/extension.js`、`out/chat.js`。现有侧栏由 [chatView.ts](../../../src/chatView.ts)、[protocol.ts](../../../src/protocol.ts)、[webview.ts](../../../src/webview.ts) 组成，会话状态集中在 [agentClient.ts](../../../src/agentClient.ts)。 [扩展清单](../../../package.json) · [构建脚本](../../../scripts/esbuild.mjs) · [README](../../../README.md#开发验证) |
| 既有代码 | [piLauncher.ts](../../../src/host/pi/piLauncher.ts) 当前给 RPC 和终端都追加 `--no-session`。`LAUNCH-01` 断言这一参数。 [启动测试](../../../tests/integration/piLauncher.test.ts) |
| 既有代码 | [agentPort.ts](../../../src/session/agentPort.ts) 已定义单连接的 `AgentPort` 和 `AgentConnection`，但 `AgentState` 只有 `model`，没有 `getEntries`、`switchSession`、`setSessionName`。 [Pi 适配](../../../src/host/pi/piAgent.ts) 已把 `get_state` 缩减为模型字段。 |
| 既有代码 | 现有集成和属性用例用 `tests/fixtures/fake-pi.cjs` 与可控 `AgentPort` 验证 `SESSION-01`、`SESSION-02` 和扩展提示时序。桌面驱动已在 `tests/e2e/workbench.ts` 封装 Quick Pick、侧栏和通知读取，在 `tests/e2e/desktop.ts` 为每条用例创建独立工作区、Pi 配置和编辑器。 [会话集成](../../../tests/integration/agentClient.test.ts) · [会话属性](../../../tests/property/agentClient.test.ts) · [工作台驱动](../../../tests/e2e/workbench.ts) |
| 约束文件 | `spec.md` 的 AC-01～AC-09 是唯一需求源。目标架构要求 `ChatSession`、`sessionHistory`、`transcript` 的职责分离，`AgentPort.open` 只接收事件监听函数并打开单次连接；页面契约仍使用 `snapshot`、`status`、`entry`、`draft`、`prompt_result`。 [定稿 spec](spec.md) · [接口与状态归属](../../architecture/target.md#接口与状态归属) · [生命周期与时序](../../architecture/target.md#生命周期与时序) |
| Pi `1.6.0` | CLI 支持 `--continue`、`--session <path|id>`、`--session-id <id>`、`--session-dir <dir>`、`--fork`、`-n/--name` 和 `--no-session`。`--fork` 不能与 `--session`、`--continue`、`--resume`、`--no-session` 同用。以路径打开会话时按会话自身的工作目录运行。 [cli.md](../../../node_modules/@earendil-works/pi-coding-agent/docs/cli.md) · [sessions.md](../../../node_modules/@earendil-works/pi-coding-agent/docs/sessions.md) |
| Pi `1.6.0` | RPC 已有 `new_session`、`switch_session { sessionPath }`、`set_session_name { name }`、`get_entries`（返回 `entries` 和 `leafId`）、`get_messages`、`get_tree`、`get_fork_messages`。`get_state` 返回 `sessionId`、`sessionFile?`、`sessionName?`。RPC 没有 `list_sessions`。`switch_session` 和 `new_session` 都允许 Pi 扩展在 `session_before_switch` 中取消。 [rpc-commands.md](../../../node_modules/@earendil-works/pi-coding-agent/docs/rpc-commands.md) · [extensions.md](../../../node_modules/@earendil-works/pi-coding-agent/docs/extensions.md) |
| Pi `1.6.0` | `SessionManager.list(cwd, sessionDir, onProgress, signal)` 返回 `SessionInfo[]`，字段包括 `path`、`id`、`cwd`、`name?`、`parentSessionPath?`、`created`、`modified`、`messageCount`、`firstMessage`、`allMessagesText`。默认目录是 `~/.pi/agent/sessions/--<编码 cwd>--/`，排序按最近修改。 [SDK](../../../node_modules/@earendil-works/pi-coding-agent/docs/sdk.md) · [sessions example](../../../node_modules/@earendil-works/pi-coding-agent/examples/sdk/11-sessions.ts) |
| Pi `1.6.0` | CLI 的会话目录优先级是 `--session-dir` → `PI_CODING_AGENT_SESSION_DIR` → `sessionDir` 设置。相对路径按 Pi 的工作目录解析。`SettingsManager.create(cwd).getSessionDir()` 可读到与 CLI 相同的设置值；`PI_CODING_AGENT_DIR` 决定 agent 根目录。 [sessions.md](../../../node_modules/@earendil-works/pi-coding-agent/docs/sessions.md) · [环境变量](../../../node_modules/@earendil-works/pi-coding-agent/docs/environment-variables.md) |
| Pi `1.6.0` | 会话文件按 JSONL 追加，条目以 `id`/`parentId` 组成树；消息条目包含 `user`、`assistant`、`toolResult`、`system`、`bashExecution`、`custom`、`branchSummary`、`compactionSummary` 等角色。`get_entries` 返回整个追加树，`leafId` 指向当前活跃叶子。 [session-format.md](../../../node_modules/@earendil-works/pi-coding-agent/docs/session-format.md) · [message-types.md](../../../node_modules/@earendil-works/pi-coding-agent/docs/message-types.md) |
| 本次新增 | 新增 `session/chatSession.ts`、`session/transcript.ts`、`session/sessionHistory.ts` 和 `host/pi/piSessionHistory.ts`，删除 `src/agentClient.ts`。没有新增 npm 依赖；Pi SDK 已是运行时依赖。新增集成、属性、桌面用例和会话 fixture。验证环境沿用 `PI_E2E_EDITOR=/opt/vscodium-bin/codium`、`PI_E2E_CLI=/usr/bin/codium`、`PI_E2E_OZONE_PLATFORM=headless`。 |

**依赖版本**：`package-lock.json` 锁定 `@earendil-works/pi-coding-agent` 1.6.0。本增量不升级 Pi，也不引入第三方会话库。 [锁文件](../../../package-lock.json)

## Constitution Check

- **只对外部失败做恢复。** 会话目录读取、会话文件存在性、SDK 查询和子进程退出都在外部 IO 边界；这些路径保留原因并把错误交给侧栏。内部状态转换只做明确的不变量检查，不用 try/catch 给内部调用兜底。 [编码规范](../../../AGENTS.md#编码规范)
- **注释和命名。** 新文件开头写一行用途，类和公开方法写 `/** */` 一行注释；注释解释「为什么」。新术语 `SessionManager.list`、`session_before_switch`、`--continue`/`--session`、`workspaceState` 和活跃分支遍历补进 `docs/syntax-notes.md`。 [格式与命名](../../../AGENTS.md#格式与命名)
- **不为兼容性让步。** 提取 `ChatSession` 后删除 `AgentClient`，同步迁移全部导入和测试；只为 RPC 模式移除 `--no-session`，原生终端启动路径本增量不改。不保留旧字段、旧类或兼容分支。 [编码规范第 4 条](../../../AGENTS.md#编码规范)
- **依赖方向。** `session/` 只导入会话模块内的文件，不导入 VS Code、Pi SDK 或 `protocol.ts`；Pi 类型和 SDK 调用留在 `host/pi/`；页面消息仍由 `protocol.ts` 声明，由 `host/vscode` 的 `chatView.ts` 做映射。 [依赖方向](../../architecture/target.md#依赖方向)
- **验证。** 每个用户路径先确认红灯，再改实现并跑回归；会话选择使用属性和集成用例覆盖事件顺序。桌面用例保留 `verification.json`、步骤、日志和截图；安装包验收时 PATH 去掉 `~/.pi/agent/bin`。 [开发验证](../../../AGENTS.md#开发验证) · [可靠性清单](../../verification/reliability-checklist.md) · [TDD](../../../.agents/skills/tdd/SKILL.md)
- **文档结构。** 本增量按模板生成 spec → plan → tasks，创建后更新索引并运行 `bash scripts/check-docs.sh`。本轮不新增架构图；当前代码地图在实现完成后更新，绘制新图时按 drawio 技能交付源文件和 PNG。 [文档结构约定](../../../AGENTS.md#文档结构约定)

## Architecture & Module Breakdown

在 `session/` 建立三个不依赖 Pi 和 VS Code 的模块：`ChatSession` 持有活跃连接、会话身份、轮次和待答对话框；`Transcript` 负责把 Pi 的持久条目和实时事件折叠成侧栏记录；`SessionHistory` 只声明会话目录查询。`host/pi/` 负责把 Pi RPC、SDK 和会话文件翻译成这些模块使用的普通数据。`extension.ts` 组装启动器、会话历史、端口工厂和 `workspaceState` 持久化，`chatView.ts` 把会话更新映射到现有页面契约。 [目标图](../../architecture/target.png) · [可编辑源图](../../architecture/target.drawio)

| 模块 | 职责与接口 | 对应 AC |
| --- | --- | --- |
| `src/session/agentPort.ts` | 保持 `AgentPort.open(onEvent)` 的单次连接语义。`AgentState` 增加 `sessionId`、`sessionFile?`、`sessionName?`；`AgentConnection` 增加 `getEntries()`、`switchSession(path)`、`setSessionName(name)`。历史条目先转成普通数据，不把 Pi 类型带进会话层。 | AC-01～AC-06 |
| `src/session/sessionHistory.ts` | 新增 `SessionTarget`、`SessionSummary` 和 `SessionHistory`。只声明查询，不读文件、不导入 SDK。 | AC-01～AC-06 |
| `src/session/transcript.ts` | 新增 `Transcript` 和 `TranscriptEntry`。负责活跃分支遍历、用户/助手/工具记录、按调用 ID 配对工具结果、12,000 字符预览和不可变快照。 | AC-01、AC-03 |
| `src/session/chatSession.ts` | 替换 `AgentClient`。持有连接、`SessionTarget`、`SessionStatus`、待答对话框、轮次和 `Transcript`；公开 `connect`、`submitPrompt`、`stop`、`newSession`、`pickSession`、`renameSession`、`pickModel`、`pickCommand`、`answerDialog`、`snapshot`、`subscribe`、`dispose`、`waitForExit`。 | AC-01～AC-06 |
| `src/host/pi/piLauncher.ts` | 只为 RPC 启动目标增加 `--continue`、`--session <absolute path>` 或 `--session-id <id>`，移除 RPC 参数中的 `--no-session`。记住的文件已被删除时回退到 `--continue`。原生终端启动路径保持现状，不接收会话目标。 | AC-01～AC-06、AC-07、AC-08 |
| `src/host/pi/piAgent.ts` | `get_state` 保留会话字段；实现 `getEntries`、`switchSession`、`setSessionName`。把 `SessionEntry` 的 `message` 转成 `AgentHistoryEntry`，只保留用户、助手、工具结果，其他条目保留树位置但标记为 `other`。 | AC-01、AC-03、AC-06 |
| `src/host/pi/piSessionHistory.ts` | 新增 Pi SDK 适配。用 `SessionManager.list(cwd, sessionDir)` 查询；按 CLI 的优先级解析 `sessionDir`（环境变量 → `sessionDir` 设置 → 默认目录），把相对路径解析成绝对路径。实现 `SessionHistory.list()`。 | AC-01～AC-06 |
| `src/extension.ts` | 读第一个工作区文件夹；按 `folder.uri` 从 `workspaceState` 读取已保存的 `SessionTarget`；组装 Pi 历史查询、RPC `openPort(target)` 和 `ChatSession`。`remember` 回调更新内存目标和 `workspaceState`。既有原生终端回调不改，也不接收或传递当前会话目标。 | AC-01～AC-06 |
| `src/chatView.ts` | 接收 `ChatSession`，订阅 `SessionUpdate` 并映射到 `HostToWebview`；`ready` 后先快照再 `connect`。新增会话选择 Quick Pick、改名输入框和会话按钮动作。 | AC-01～AC-06 |
| `src/protocol.ts`、`src/webview.ts`、`media/chat.css` | 页面契约增加会话 ID、名称和 `pick_session`、`rename_session` 动作；头部显示会话名称与 ID，不暴露会话文件路径；新增会话选择与改名按钮。沿用现有 DOM 和 `setState` 草稿。 | AC-01～AC-06 |

目标架构的目录表把会话目录查询归在 `host/pi/piAgent.ts`、`piResources.ts` 一行。本增量把 SDK 查询拆到 `piSessionHistory.ts`，避免让 RPC 适配器承担全部运行时 SDK 依赖；模块职责仍属于 `host/pi`，实现完成后更新当前代码地图。

**启动与恢复数据流**

1. 扩展激活时取第一个工作区文件夹。`workspaceState` 键为 `pi.session.<folder.uri.toString()>`，值存 `SessionTarget` 的 JSON（`continue`／`file`／`id`）。没有记录时初始目标为 `{ kind: "continue" }`。
2. 侧栏发送 `ready` 后，`chatView` 订阅会话并发送当前快照，再调用 `ChatSession.connect()`。`connect()` 用当前目标调用 `openPort(target)`，注册事件监听后请求 `get_state`，再请求 `get_entries`。
3. 只有连接仍是当前连接时，会话才应用 `sessionId`、`sessionFile`、`sessionName` 和模型；`Transcript.replace()` 从 `leafId` 沿 `parentId` 回溯活跃分支，重建记录；随后发送一次 `snapshot`，再进入 `idle`。`remember` 按 `get_state` 保存目标：有 `sessionFile` 记 `{ kind: "file", path }`，只有 `sessionId` 时记 `{ kind: "id", id }`。
4. 新建、切换和改名都在 `phase === "idle"` 时进入 `working`。Pi 确认后重新读取 `get_state` 和 `get_entries`，替换身份和历史，再发送快照。Pi 取消 `new_session` 或 `switch_session` 时只回到 `idle`，不替换身份或记录。
5. 窗口重载后扩展宿主重新激活，从 `workspaceState` 读到目标：`file` 用 `--session <path>`；`id` 用 `--session-id <id>`；记住的文件已被删除时启动器回退到 `--continue`。
6. 扩展命令返回 `handled` 且没有活跃轮次时，会话重新读一次 `get_state`。`sessionId` 变化表示 Pi 扩展切换了会话，随后读 `get_entries` 并替换快照；只有 `sessionName` 变化时只更新标题。

## Data Model（如适用）

| 数据 | 字段与约束 | 对应 AC |
| --- | --- | --- |
| `SessionTarget` | `{ kind: "continue" } \| { kind: "file"; path: string } \| { kind: "id"; id: string }`。`path` 只保存绝对路径，`continue` 表示让 Pi 选择当前目录最近会话，`id` 用于会话已确认但文件尚未落盘的情况。 | AC-01～AC-06、AC-07 |
| `SessionSummary` | `path`、`id`、`name?`、`firstMessage`、`messageCount`、`modified`（ISO 字符串）。由 `SessionManager.list` 映射，顺序沿用 Pi 的最近修改排序。 | AC-02、AC-03、AC-05 |
| `AgentState` | `model?`、`sessionId`、`sessionFile?`、`sessionName?`。`sessionId` 是 Pi 确认的当前身份；`sessionFile` 是恢复和持久化目标。 | AC-01～AC-06 |
| `AgentHistoryEntry` | `{ type: "message"; id; parentId; message }` 或 `{ type: "other"; id; parentId }`。`message` 是 `user`、`assistant`（含工具调用）或 `tool_result`。保留 `id`/`parentId` 才能只取活跃分支。 | AC-01、AC-03、AC-06 |
| `TranscriptEntry` | 与当前页面 `ChatEntry` 同形：`user`/`assistant`/`notice`/`error` 的 `text`，或工具的 `name`、`input`、`output`、`status`。工具输出和输入各截到 12,000 字符。 | AC-01、AC-03 |
| `SessionStatus` | `phase`、`workspace?`、`model?`、`session?`、`message?`、`dialog?`、`startupDiagnostic?`。`session` 为 `{ id, name? }`。 | AC-01～AC-06 |
| `workspaceState` | 键 `pi.session.<folder.uri.toString()>`，值为 `SessionTarget` 的 JSON（`continue`／`file`／`id`）或 undefined。窗口重载后按它构造启动目标。 | AC-01、AC-07 |
| 页面契约 | `ChatStatus` 增加 `session`；`WebviewToHost` 增加 `pick_session` 和 `rename_session`。`snapshot`、`status`、`entry`、`draft`、`prompt_result` 类型不变。 | AC-01～AC-06 |

## API / Interface Contracts（如适用）

### `src/session/agentPort.ts`

```ts
export interface AgentState {
  model?: AgentModel;
  sessionId: string;
  sessionFile?: string;
  sessionName?: string;
}

export interface AgentToolCall {
  id: string;
  name: string;
  input: string;
}

export type AgentHistoryMessage =
  | { role: "user"; text: string }
  | { role: "assistant"; text: string; error?: string; tools: AgentToolCall[] }
  | { role: "tool_result"; callId: string; name: string; output: string; isError: boolean };

export type AgentHistoryEntry =
  | { type: "message"; id: string; parentId: string | null; message: AgentHistoryMessage }
  | { type: "other"; id: string; parentId: string | null };

export interface AgentHistory {
  entries: AgentHistoryEntry[];
  leafId: string | null;
}

export interface AgentConnection {
  getState(): Promise<AgentState>;
  getEntries(): Promise<AgentHistory>;
  switchSession(sessionPath: string): Promise<{ cancelled: boolean }>;
  setSessionName(name: string): Promise<void>;
  // 既有：listCommands、submitPrompt、stop、newSession、listModels、setModel、
  // answerDialog、dispose
}

export interface AgentPort {
  open(onEvent: (event: AgentEvent) => void): AgentConnection;
}
```

- `AgentPort` 不接受会话目标。目标由 `ChatSession` 持有，通过组装入口提供的端口工厂在每次 `open` 前交给启动器。 [单连接语义](../../architecture/target.md#接口与状态归属)
- `getEntries` 的 `entries` 保持 Pi 的追加顺序；`leafId` 为 null 表示空会话。`other` 条目只用于维持 `parentId` 链。
- `setSessionName` 对空名称直接拒绝，不发送 RPC；Pi 也会拒绝空名称。

### `src/session/sessionHistory.ts`

```ts
export type SessionTarget = { kind: "continue" } | { kind: "file"; path: string };

export interface SessionSummary {
  path: string;
  id: string;
  name?: string;
  firstMessage: string;
  messageCount: number;
  modified: string;
}

export interface SessionHistory {
  list(): Promise<SessionSummary[]>;
}
```

### `src/host/pi/piSessionHistory.ts`

```ts
export function createPiSessionHistory(cwd: string): SessionHistory;
```

- 解析 `PI_CODING_AGENT_SESSION_DIR`；有值时展开 `~` 并按 `cwd` 解析相对路径。
- 没有环境变量时调用 `SettingsManager.create(cwd).getSessionDir()`，同样按 `cwd` 解析相对路径。
- 结果传给 `SessionManager.list(cwd, sessionDir)`，`modified` 用 `toISOString()`。排序、cwd 过滤、旧版本迁移交给 SDK。

### `src/session/transcript.ts`

```ts
export class Transcript {
  clear(): void;
  snapshot(): TranscriptEntry[];
  replace(history: AgentHistory): void;
  append(kind: "user" | "notice" | "error", text: string): TranscriptEntry;
  appendAssistantDelta(text: string): TranscriptEntry | undefined;
  finishAssistant(text: string, error?: string): TranscriptEntry | undefined;
  startTool(callId: string, name: string, input: string): TranscriptEntry;
  updateTool(callId: string, output: string): TranscriptEntry | undefined;
  endTool(callId: string, output: string, isError: boolean): TranscriptEntry | undefined;
  finishRun(aborted: boolean): TranscriptEntry[];
}
```

- `replace` 从 `leafId` 回溯到根，反转后按顺序折叠：`user` 生成用户条目，`assistant` 生成有文本的助手条目并为每个 `toolCall` 生成运行中的工具条目，`tool_result` 按 `callId` 更新工具输出和状态。没有结果的工具在快照末尾标记为 `error`。 [持久条目](../../../node_modules/@earendil-works/pi-coding-agent/docs/session-format.md)
- `snapshot()` 和每次返回的条目都是副本；内部更新替换对象，不修改已经交给 `ChatSession` 的值。
- 图片内容在历史恢复中显示为 `[图片]` 占位；本轮不渲染附件。

### `src/session/chatSession.ts`

```ts
export interface ChatSessionOptions {
  workspace?: { name: string; path: string };
  history?: SessionHistory;
  initialTarget: SessionTarget;
  openPort?: (target: SessionTarget) => AgentPort;
  remember: (target: SessionTarget) => void;
}

export type SessionUpdate =
  | { type: "snapshot"; entries: TranscriptEntry[]; status: SessionStatus }
  | { type: "status"; status: SessionStatus }
  | { type: "entry"; entry: TranscriptEntry }
  | { type: "draft"; text: string; append?: boolean }
  | { type: "prompt_result"; accepted: boolean };

export class ChatSession {
  constructor(options: ChatSessionOptions);
  snapshot(): void;
  subscribe(listener: (update: SessionUpdate) => void): () => void;
  connect(): Promise<void>;
  submitPrompt(text: string): Promise<void>;
  stop(): Promise<void>;
  newSession(): Promise<void>;
  pickSession(pick: (sessions: SessionSummary[]) => Promise<SessionSummary | undefined>): Promise<void>;
  renameSession(ask: (current: string | undefined) => Promise<string | undefined>): Promise<void>;
  pickModel(pick: (models: AgentModel[]) => Promise<AgentModel | undefined>): Promise<void>;
  pickCommand(pick: (commands: AgentCommand[]) => Promise<AgentCommand | undefined>): Promise<void>;
  answerDialog(id: string, value: string | boolean | null): void;
  dispose(): void;
  waitForExit(): Promise<void>;
}
```

- `connect` 成功时应用身份、替换历史并发送快照；失败时清理连接、保留最近历史和启动诊断，进入 `offline`。
- `newSession`、`pickSession`、`renameSession` 只在 `idle` 时执行；先进入 `working`，阻止第二个操作。异步结果在应用前用 `this.connection === connection` 校验。
- `switch_session` 返回 `cancelled: true` 时不读取历史、不更新身份、不加错误条目；把阶段恢复为 `idle`，可附一条状态消息。
- 命令返回 `handled` 且没有活跃轮次时调用一次 `refreshAfterHandled()`：比较 `sessionId`，变化时替换历史，只有名称变化时更新标题。

### `src/host/pi/piLauncher.ts`

```ts
export interface PiLauncher {
  (mode: "rpc", target?: SessionTarget): PiLaunch;
  (mode: "tui"): PiLaunch;
}

export function createPiLauncher(
  extensionPath: string,
  cwd: string,
): PiLauncher;
```

RPC 参数生成规则：

| RPC 目标 | RPC 参数 |
| --- | --- |
| 无目标或 `{ kind: "continue" }` | `<cli> --mode rpc --continue` |
| `{ kind: "file", path }` 且文件存在 | `<cli> --mode rpc --session <path>` |
| `{ kind: "file", path }` 且文件已不在 | `<cli> --mode rpc --continue`，侧栏补一条说明 |
| `{ kind: "id", id }` | `<cli> --mode rpc --session-id <id>` |

- RPC 不传 `--session-dir`、`--fork`、`--name` 或 `--no-session`。目录和名称交给 Pi 的设置与 RPC 改名。
- 原生终端继续使用当前启动路径；本增量不改终端参数，不传递 RPC 会话目标，也不定义两种入口间的交接行为。
- `--session` 接收绝对路径，避免 Pi 子进程当前目录与扩展宿主不同导致解析差异。

### `src/protocol.ts`

```ts
export interface ChatStatus {
  // 既有字段
  session?: { id: string; name?: string };
}

// 既有动作保持不变，新增：
export type WebviewToHost =
  | { type: "pick_session" }
  | { type: "rename_session" }
  | { type: "prompt"; text: string }
  | { type: "dialog"; id: string; value: string | boolean | null };
```

- `chatView` 把 `SessionUpdate` 映射成 `HostToWebview`；页面契约不直接依赖会话模块类型。
- `canOpenPiTerminal` 仍由 `chatView` 根据 `startupDiagnostic` 计算，不进入 `SessionStatus`。

### 页面与 Quick Pick

| 入口 | 行为 | 定位 |
| --- | --- | --- |
| 会话标题按钮 | 显示 `sessionName` 或「未命名会话」和可见会话 ID；点击打开 Quick Pick。 | `#session` |
| 会话标识 | `data-session-id` 跟随当前状态更新，供桌面用例与人工核对；页面不接收会话文件路径。 | `#session` |
| 改名 | 打开 `showInputBox`，回车提交；空白和取消不发送 RPC。 | `#rename-session` |
| 新建 | 沿用现有按钮和 `new_session` 动作。 | `#new-session` |
| 选择器 | `label` 为名称或首条消息，`description` 为另一项和当前标记，`detail` 为会话 ID 与修改时间；`matchOnDescription: true`。 | Quick Pick |

## Key Technical Decisions

1. **决策** 启动参数按三种目标生成：无记录用 `--continue`，已保存且存在的文件用 `--session <absolute path>`，只有已确认 ID、文件尚未落盘时用 `--session-id <id>`；记住的文件已不在时回退 `--continue` 并补一条说明；不传 `--session-dir`。对应 AC-01、AC-07、AC-08。
   - **理由** `--continue` 让没有记录的新工作区接续 Pi 自己的最近会话；`--session` 让用户切换过的旧会话在窗口重载后仍被精确恢复；`--session-id` 是 Pi 为「已有 ID、尚无文件」提供的语义，存在则打开、缺失则创建，不会误接到上一条有内容的会话。不传 `--session-dir` 避免覆盖用户的 Pi 配置，也避免宿主与 Pi 使用不同目录。
   - **放弃的替代方案及原因** 始终 `--continue` 会在切换旧会话后重载时回到最近修改的会话，也会把新建的空会话换成旧会话。始终用新会话会丢失持久化目标。启动时传 `--session-dir` 会把测试隔离方式带进产品，并改变用户的 Pi 设置语义。显式创建空文件会重复 Pi 的会话格式和迁移逻辑。

2. **决策** 会话选择器由宿主用 Pi SDK `SessionManager.list(cwd, sessionDir)` 查询。对应 AC-02、AC-03、AC-05。
   - **理由** SDK 与 Pi 使用同一套会话头解析、旧版本迁移、cwd 分组和最近修改排序；`SessionInfo` 直接提供名称、首条消息和文件路径。RPC 1.6.0 没有 `list_sessions`。
   - **放弃的替代方案及原因** 直接解析 `sessions/*.jsonl` 会重复会话格式、迁移和 cwd 编码逻辑，Pi 升级时容易漂移。等待 RPC 增加命令需要改 Pi 或升版本，超出本轮。

3. **决策** 恢复历史使用 `get_entries` 和 `leafId` 回溯活跃分支，不使用 `get_messages`。对应 AC-01、AC-03。
   - **理由** `get_entries` 保留完整会话树、条目 ID 和压缩前历史；沿 `parentId` 回溯后能得到与 Pi 当前分支一致的记录。`get_messages` 返回当前模型上下文，压缩后会丢失旧消息并包含摘要伪角色，不适合作为侧栏历史。
   - **放弃的替代方案及原因** `get_messages` 实现更短，但会改变用户在压缩后看到的历史。`get_tree` 返回整棵树，仍需选择活跃分支，且比 `get_entries` 多一层嵌套。

4. **决策** 提取 `ChatSession`、`Transcript`、`SessionHistory` 三个会话模块，删除 `AgentClient`。`AgentPort` 保持单次连接；会话目标由 `ChatSession` 持有，通过 `extension.ts` 的 `openPort(target)` 工厂在连接前注入启动参数。对应 AC-01～AC-06。
   - **理由** 会话身份、历史和轮次是会话层的状态；子进程和请求表属于连接层。把目标放在 `AgentPort.open` 会把身份塞进连接，断开重连时无法切换到最新会话。
   - **放弃的替代方案及原因** 在 `AgentConnection` 上增加 `switchSessionTarget` 会把启动参数带进传输接口。保留 `AgentClient` 包装层会违反「删除旧入口」的约束。把 `ChatSession` 继续放在 `agentClient.ts` 会让文件职责和测试命名继续混淆。

5. **决策** 用 `workspaceState` 保存当前会话目标（`SessionTarget` 的 JSON），键按第一个工作区 URI 区分；每次 `get_state` 成功后更新：有 `sessionFile` 记 `file`，没有则记 `id`。对应 AC-01、AC-07。
   - **理由** 窗口重载会销毁扩展宿主，普通字段无法保留；`workspaceState` 由 VS Code 按工作区持久化，适合保存「这个工作区最后使用哪个会话」。保存目标而不是只存文件路径，才能在同一份记录里区分「按文件恢复」和「按 ID 恢复」。
   - **放弃的替代方案及原因** `globalState` 会让多个工作区互相覆盖。`webview` 的 `setState` 只保存页面草稿，扩展宿主重载后不可用。只存文件路径会让空会话退化成 `continue`。

6. **决策** 新建、切换和改名统一走 `whileIdle` 串行入口；在打开选择器前进入 `working`，并用连接对象校验异步结果。Pi 取消切换时保留身份和历史。对应 AC-03、AC-04。
   - **理由** 切换和新建会替换 Pi 的运行时，并发操作可能把旧会话的结果写入新快照。连接对象校验能丢弃选择器打开期间断开或重连的结果。
   - **放弃的替代方案及原因** 依赖页面禁用按钮不够，命令、快捷键和测试仍可同时触发。为每次切换加独立 token 会比连接身份更复杂，且当前一个窗口只允许一条活跃连接。

7. **决策** 命令返回 `handled` 且无活跃轮次时比较 `sessionId` 并刷新历史。对应 AC-06。
   - **理由** Pi 扩展命令可以通过 `ctx.switchSession()` 切换运行时，但不会给 RPC 客户端单独的事件。`handled` 是命令完成和状态稳定的边界。
   - **放弃的替代方案及原因** 在每次 `agent_settled` 都刷新会增加无意义的 `get_state`。监听 `session_start` 事件需要 RPC 树里新增事件映射，且无法区分当前连接是否已经切换。

8. **决策** 界面沿用现有 DOM 和 Quick Pick，在头部增加会话按钮、改名按钮和数据属性。对应 AC-01～AC-06。
   - **理由** React 侧栏是后续增量，本轮先验证会话核心与持久化，不把 UI 迁移和状态迁移绑在一起。Quick Pick 已用于模型和命令，测试驱动已有读取 helper。
   - **放弃的替代方案及原因** 在 Webview 内实现会话列表会复制 Quick Pick 的键盘、筛选和可访问性行为。把标题塞进状态文本无法提供可点击入口。

9. **决策** 页面契约继续放在 `protocol.ts`，`chatView` 把 `SessionUpdate` 映射为 `HostToWebview`；不把 `protocol.ts` 搬进 `contracts/`。对应 AC-01～AC-06。
   - **理由** `contracts/sidebar.ts` 属于 React 迁移的结构调整；本轮保持页面契约稳定，只增加会话字段和动作，降低桌面回归范围。
   - **放弃的替代方案及原因** 让 `session/` 直接导入 `protocol.ts` 会违反依赖方向。现在做完整契约迁移会把 002 的范围扩大到 003 之后。

10. **决策** 切换、新建和恢复会话都不清空未发送的草稿。对应 AC-02、AC-03。
   - **理由** 草稿属于页面状态，Pi 的会话历史里没有它；清空等于用户丢字。草稿只在下一次提问时发送，用户看到会话切换后仍有修改机会。
   - **放弃的替代方案及原因** 清空草稿需要新增页面动作和断言，并把「切换会话」和「丢弃输入」绑在一起，风险大于收益。

## Risks & Open Items

### TDD 与 AC 验收

新模块没有可以调用的现有入口时，先确认用户路径的桌面红灯，再声明类型并写模块断言；红灯原因必须是「缺少该行为」，不能是导入错误、fixture 缺失或环境错误。模块测试若在实现后第一次运行就通过，按 001 的规则记为基线覆盖，不冒充 AC 红灯。所有红灯和绿灯输出保存在 `test-results/002-session-core-persistence/<运行目录>/`，桌面证据保存在 `test-results/e2e/<运行目录>/`。 [TDD](../../../.agents/skills/tdd/SKILL.md) · [可靠性清单](../../verification/reliability-checklist.md)

| 阶段 | 先运行确认失败 | 通过后要留的证据 |
| --- | --- | --- |
| 启动参数与历史查询（AC-01～AC-03、AC-07） | 更新 `LAUNCH-01` 后，旧启动器仍输出 `--no-session`，断言 `--continue`、`--session` 或 `--session-id` 失败。会话选择器的桌面路径在旧侧栏没有 `#session` 控件，等待超时。 | `LAUNCH-02` 覆盖 continue、存在文件、记录文件缺失、按 ID 四种目标；`HISTORY-01` 用临时会话目录验证名称、首条消息、排序和 cwd 过滤。检查会话文件数与 Pi 配置一致。 |
| 快照重建（AC-01、AC-03） | 旧侧栏重载后历史为空、会话 ID 不存在；先记录重载前的文本和 ID，确认可观察差异。 | `TRANSCRIPT-01` 用带分支和工具调用的条目验证只取活跃分支、按调用 ID 配对、12,000 字符截断；桌面重载后比对会话文件头 ID 和记录文本。 |
| 新建、切换与串行（AC-02、AC-03） | 旧侧栏只有「新会话」，没有恢复入口；新会话后旧记录无法找回。用同一工作区先建两条会话，确认红灯。 | `SESSION-03`、`SESSION-04` 用受控连接验证恢复、新建、切换、取消和过期结果；桌面记录两条会话文件、选择器条目和切换后的写入目标。 |
| 取消、改名与扩展切换（AC-04～AC-06） | 旧侧栏没有改名按钮和会话选择；加载取消切换扩展后只能观察到历史未变，缺少可恢复入口。先运行确认失败。 | 测试扩展记录 `session_before_switch` 的 reason 和 target；改名后读取 `session_info`；扩展命令切换后比对 `get_state.sessionId`、当前历史和下一次提问落点。 |
| 回归与安装包（AC-09） | 先记录现有 RPC、SESSION 和 E2E 基线；实现后任何新跳过都视为失败。 | 运行 `npm run lint`、`format:check`、`check`、`npm test`、`npm run test:property` 和 E2E；打包 VSIX，在去掉 `~/.pi/agent/bin` 的 PATH 下复跑会话和既有路径，记录 Pi/Node/编辑器版本与 VSIX SHA-256。 |

### 属性测试（AC-03、AC-06）

| 文件与属性依据 | 合法输入生成器 | 断言 |
| --- | --- | --- |
| `tests/property/chatSession.test.ts`，AC-03/04/06 与目标架构的会话时序 | 用可控 `AgentPort` 生成 `get_state`、`get_entries`、`switch_session`、`new_session`、`set_session_name`、提问接受、`agent_settled`、断开和重连的合法顺序。生成选择器打开后取消、切换被 Pi 取消、连接在等待期间被替换。 | 空闲后才能发起切换；`working` 期间不再发起第二个切换或提问；`cancelled` 不改变身份和历史；旧连接的应答不写新快照；重连使用最后确认的 `SessionTarget`；`handled` 后 `sessionId` 变化会替换历史，名称变化只更新标题。 |
| `tests/property/transcript.test.ts`，AC-01/03 与 session-format 约定 | 生成带分支的树、`leafId`、用户/助手/工具条目、未知角色、重复工具调用 ID 和超过 12,000 字符的输入。 | 只输出从 `leafId` 到根的活跃分支；`other` 条目只参与链路不生成记录；工具结果按 `toolCallId` 更新同一条记录；快照不共享可变对象；输入和输出都截断到 12,000 字符。 |

每条从 300 次生成起步。失败时保留 `seed`、`path`、最小反例和被测版本，用 `FC_SEED`、`FC_PATH` 重放，并把合法最小反例固定为回归用例。 [属性测试规则](../../verification/reliability-checklist.md#属性测试)

### 回归与桌面门禁

- `LAUNCH-01` 更新为新的参数规则；`SESSION-01`、`SESSION-02` 保留原断言，迁移到 `tests/integration/chatSession.test.ts`。RPC-01/02、RPC-P01 的用例名和断言不变。
- 桌面新增 `E2E-04` 窗口重载恢复（含新建后未发消息的空会话）、`E2E-05` 新建后恢复旧会话、`E2E-06` 切换与写入目标、`E2E-07` 取消切换、`E2E-08` 改名、`E2E-09` Pi 扩展命令切换、`E2E-11` 会话文件缺失说明。AC 编号与 001 的 AC-01～AC-06 不复用，避免 `-t` 过滤重名。
- 桌面环境使用 `PI_E2E_EDITOR=/opt/vscodium-bin/codium`、`PI_E2E_CLI=/usr/bin/codium`、`PI_E2E_OZONE_PLATFORM=headless`。每条用例使用独立 `PI_CODING_AGENT_DIR`，会话目录在临时 agent 目录下。
- 安装包验收先打包 `out/pi-vscode-0.0.1.vsix`，在 PATH 去掉 `~/.pi/agent/bin` 的干净环境安装，再跑 `E2E-04`、`E2E-07`、`E2E-08`、`E2E-11` 和 `E2E-01`。记录 VSIX SHA-256、Pi 版本和会话文件数量。
- 变更范围同时匹配 [可靠性清单](../../verification/reliability-checklist.md) 的 R-04 和新增的会话恢复条目；功能地图补充会话入口、定位和可观察结果。

### 风险与未闭环项

- **OPEN（AC-01）窗口重载的桌面取证。** `Developer: Reload Window` 会销毁渲染页面和扩展宿主，CDP 的页面 session 可能失效。计划在 `workbench` 中重新附着工作台页面、重新打开侧栏并等待 `#session`，截图前重新解析当前页面。如果重载命令无法稳定重连，退化为 `Developer: Restart Extension Host` 仍需说明差异；不能用收起侧栏代替窗口重载。
- **OPEN（AC-01、AC-02）Pi 子进程在扩展宿主退出时的收尾。** 窗口重载可能让旧 RPC 子进程在后台短暂存活。用例要等待新侧栏就绪后再读会话文件，确认文件数不变；若出现孤儿进程，需要记录进程和 stderr，再决定是否在 `dispose` 中加强等待。
- **RESOLVED（AC-07）空会话未落盘。** `SessionManager.newSession` 只在第一条记录时创建文件。记住 `{ kind: "id", id }` 并用 `--session-id` 启动；`getState` 报出 `sessionFile` 后改记 `{ kind: "file", path }`。`LAUNCH-02` 覆盖该分支，`E2E-04` 覆盖空会话重载。
- **RESOLVED（AC-08）会话文件外部删除。** 目标为 `file` 但连接后 `sessionFile` 与记住的路径不一致时，接续 Pi 选中的会话，并在侧栏追加一条说明原会话不可用的通知。
- **RESOLVED（草稿）切换后的草稿归属。** 保留草稿，见关键决策 10。
- **OPEN（AC-04）取消切换的 fixture。** Pi 扩展的 `session_before_switch` 只在项目受信任且扩展加载时生效。桌面用例要使用独立 `defaultProjectTrust: "always"` 配置，并确认取消原因来自 `reason === "resume"`，而不是命令或新会话路径。
- **OPEN（AC-06）扩展命令切换的结算边界。** `ctx.switchSession` 会替换扩展运行时；命令处理器不能在切换后继续使用旧 `ctx`。fixture 使用 `withSession` 在新上下文里通知。侧栏只承诺在 `handled` 后刷新，命令返回 `started` 或 `queued` 时不保证立即同步。
- **OPEN（性能）会话选择器的加载时间。** `SessionManager.list` 会读取目录内会话，历史很多时 Quick Pick 打开可能变慢。本轮不加载进度条，也不缓存列表；如果桌面用例出现超时，记录会话数量和加载时间，再决定是否使用 `onProgress` 或延迟加载。
- **OPEN（打包）SDK 进入扩展宿主包。** 运行时导入 `SessionManager` 和 `SettingsManager` 会增加 `out/extension.js` 体积并拉入 Node 模块。实现后测量构建产物并跑安装包冒烟；如果扩展宿主加载失败，改用受支持的 SDK 导出路径，不改用直接读 JSONL。
