# 输入框斜杠命令补全 — 技术方案

## Technical Context

| 环境 | 约定与来源 |
| --- | --- |
| 会话 | `AgentConnection.listCommands()` 把 Pi `get_commands` 转成 `AgentCommand`。`ChatSession.pickCommand()` 使用其中的扩展命令。 |
| 输入 | React 受控输入框与 `@` 候选已有方向键、Enter、Esc、输入法和光标恢复处理。 |
| 验证 | Vitest、fast-check、真实 Pi 与 VSCodium。见 [需求契约](spec.md)。 |

## Constitution Check

- 在 006 基线上先确认可见行为与属性用例失败，再修改实现。
- 宿主只发名称、描述和来源显示文字。Pi 保持命令来源与执行权限的决定权。
- 补全动作只编辑草稿。复用原有提问、对话框和接受回执，回归工作台的「＋ 命令」与 `@`。

## Architecture & Module Breakdown

输入框从单点光标判断命令名或文件查询。页面对命令读请求防抖，宿主从当前 Pi 连接读取扩展命令并筛选。选中候选后页面替换开头的完整命令名，恢复光标。用户另行提交时才走现有 `prompt` 路径。

| 路径 | 职责 |
| --- | --- |
| `src/session/chatSession.ts` | 共用扩展命令筛选，读取候选期间允许用户继续编辑、提交或切换会话。 |
| `src/host/vscode/chatBridge.ts`、`src/contracts/sidebar.ts` | 校验查询，筛选命令，向原页面交付带请求与会话 ID 的结果。 |
| `src/webview/commandQuery.ts`、`src/webview/sidebarState.ts` | 定位命令名，核对查询版本与会话，补全时保留原有参数。 |
| `src/webview/chatApp.tsx`、`src/webview/composer.tsx`、`media/chat.css` | 调度请求，复用候选列表交互和光标恢复。 |

## Data Model（如适用）

- 命令候选保存名称、可选描述和来源显示文字。命令名标识同一列表中的候选。
- 查询保存单点光标、开头命令名的结束偏移和光标前的关键词。空白及之后的字符属于后缀。选择时替换整个命令名。
- 活动查询绑定请求 ID、会话 ID 和草稿版本。相同草稿中移动光标也使新的查询替换旧的查询。关闭、提交或会话失效时清空候选。

## API / Interface Contracts（如适用）

- `search_commands { requestId, sessionId, query }` 发给宿主。`command_search_result { requestId, sessionId, items | error }` 只送回发起绑定。过期会话不交付候选。
- 只读查询不改变会话阶段。成功结果与当前输入仍匹配才可显示。页面按当前请求和命令名接受选择。
- `prompt { requestId, text, referenceIds }` 沿用现有契约，包括扩展命令携带文件或选区引用时的提示。

## Key Technical Decisions

- **共用 Pi 的扩展命令目录。** 「＋ 命令」和 `/` 都从当前连接读取扩展命令，候选跟随 Pi 的项目信任。
- **沿用候选处理。** 使用现有防抖时长、方向键、Enter、Esc 和组词规则。查询结果与活动输入关联。
- **保留参数。** 开头命令名后已有的空白与参数原样保留，用相同的替换规则计算页面草稿与恢复光标的位置。

## Risks & Open Items

| 风险 | 验证 |
| --- | --- |
| 补全误触发执行，或影响已有「＋ 命令」的一次 Enter 提交。 | 桌面用例分别检查候选选择、实际提示和已有选择器的提交。 |
| 光标偏移、旧候选或会话切换误改草稿。 | 属性用例生成多字节字符、参数、光标与不同顺序的回执。 |
| 项目信任影响候选可见性。 | 独立配置运行真实 Pi，验证允许和拒绝时的候选。 |
