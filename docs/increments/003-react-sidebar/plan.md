# React 侧栏 — 技术方案

## Technical Context

| 项目 | 约定 | 来源 |
| --- | --- | --- |
| 扩展运行环境 | VS Code 1.106+、宿主 PATH 上的 Node.js 22.19+、随包 Pi 1.6.0。 | 既有代码库 `package.json`、`package-lock.json` 和 `README.md` |
| 构建与渲染 | TypeScript、esbuild、marked、DOMPurify。加入同版本的 React、React DOM 和对应类型，锁定依赖版本。宿主入口输出 `out/extension.js`，TSX 浏览器入口输出 `out/chat.js`。 | 既有 `scripts/esbuild.mjs`，本次新增 React 构建 |
| 测试 | Vitest、fast-check，桌面 E2E 运行真实 Pi 和回环模型服务。 | 既有 `package.json` 和 `tests/` |

## Constitution Check

- 新文件以中文用途行开头，类及对外方法用一行 JSDoc 说明。按仓库的命名、类型导入、Promise 和 Prettier 约定实现。
- 在 Webview 消息入口检查动作与所需字段。对 Pi RPC 失败显示用户可见原因，由现有断开流程回收连接并在重连时同步状态。
- 切换浏览器入口时删除已替换的 `src/webview.ts`、`src/protocol.ts` 和 `src/chatView.ts`，同步导入、测试驱动与代码地图。
- 以 spec 的用户动作和可观察结果为断言。新增行为先在公开入口确认红灯，等价迁移使用既有回归做基线。对页面绑定、提交回执和设置结果的时序补充 `tests/property/` 用例。 [项目约定](../../../AGENTS.md) · [属性测试规则](../../verification/reliability-checklist.md#属性测试)

## Architecture & Module Breakdown

`extension.ts` 组装 VS Code 侧栏和 `ChatSession`。`chatBridge` 把会话的快照与增量转换成 Webview 消息，并将页面动作转交给会话或工作台。`ChatSession` 通过 `AgentConnection` 访问 Pi，只有 `host/pi/` 识别 RPC 字段。

| 路径 | 职责 |
| --- | --- |
| `src/host/vscode/chatView.ts`、`chatHtml.ts` | 注册页面绑定，配置资源根目录，输出带 CSP 的 `#root`、脚本和样式地址。页面销毁时只释放该页面的消息和会话订阅，扩展入口管理窗口的会话释放。 |
| `src/host/vscode/chatBridge.ts`、`selection.ts` | 处理 `ready`、分派消息、映射会话状态，接入会话和命令 Quick Pick、改名输入框、编辑器选区及启动失败后的终端入口。选区按 Pi 工作区根目录校验。 |
| `src/contracts/sidebar.ts` | 声明可序列化的页面消息。`session/` 使用自己的状态和记录类型，Webview 只通过 `import type` 使用页面契约。 |
| `src/webview/main.tsx`、`chatApp.tsx` | 获取一次 VS Code Webview API，用 `createRoot` 挂载侧栏。组合对话与 Settings，按宿主提供的操作可用性渲染控件。 |
| `src/webview/useSidebar.ts`、`sidebarState.ts` | 监听消息并发送 `ready`，用独立 reducer 归并快照和增量，恢复和保存草稿，关联页面请求与回执。独立的 reducer 供属性测试直接验证。 |
| `src/webview/composer.tsx`、`transcriptView.tsx`、`dialogView.tsx` | 处理输入键盘行为，按记录 ID 更新聊天和工具卡片，按请求 ID 展示待答对话框。助手 Markdown 复用净化规则，工具和诊断内容作为文本渲染。 |
| `src/webview/sessionPicker.tsx`、`settingsView.tsx` | 顶部展示当前会话，调用工作台选择和改名。Settings 显示确认过的模型与推理档位、候选、加载和变更失败提示。 |

页面先监听 `message` 再发 `ready`。桥接在同一回调里向该页面发快照、订阅一次增量，再发起连接。旧页面解绑后，提问回执、设置结果和命令选择的回填只交付给仍有效的原页面。Pi 主动发送的草稿更新随会话事件交给当前页面。流式记录沿用 `transcript` 的 ID 和顺序，记录组件以 ID 为 `key`。

## Data Model（如适用）

| 数据 | 持有方与约束 |
| --- | --- |
| 会话 ID、标题、记录和待答提示 | `ChatSession` 提供快照及增量。`snapshot` 替换记录与状态，`entry` 以 ID 更新已有位置或追加新记录。页面仅获得会话 ID 与标题，持久会话文件路径留在宿主。 |
| 草稿与待确认提交 | Webview 用 `getState()`／`setState()` 保存 `{ draft }`。待确认项记录 `requestId` 和提交时的草稿版本。键盘输入和宿主草稿更新推进版本。收到匹配成功回执且版本仍相同时清空草稿。 |
| 已确认的模型与推理档位 | `ChatSession` 从 `AgentState` 同步当前值。模型由 `{ provider, id }` 标识。会话切换、新建、连接和扩展命令引发的同步一并刷新模型与档位。 |
| Settings 候选与请求 | 宿主从当前连接读取候选。页面按 `requestId`、当前会话和已确认模型关联结果，模型或会话变化时重新读候选。页面展示 Pi 确认值，提交中的选择单独显示等待状态。 |

## API / Interface Contracts（如适用）

| 边界 | 本次契约 |
| --- | --- |
| 会话读接口 | `ChatSession.getSnapshot()` 返回当前记录和状态副本，`subscribe(listener)` 返回解绑函数。会话负责算出可提问、停止、操作会话或修改设置的状态。 |
| 提问回执 | 页面发 `prompt { requestId, text }`。`ChatSession` 将接受结果交给该次调用的回调，桥接发 `prompt_result { requestId, accepted }`。拒绝或连接断开时结算为失败，停止仍等待提问接受流程结算。回执与 `agent_settled` 的轮次收尾分别处理。 |
| 既有工作台入口 | `pick_session`、`rename_session`、`new_session`、`pick_command`、`attach_selection`、`open_pi_terminal`、`connect`、`stop` 和 `dialog` 映射到原有用户操作。`dialog { id, value }` 使用 Pi 原请求 ID，`null` 表示取消。 |
| Settings 请求 | 页面发 `read_settings { requestId }`、`set_model { requestId, model }`、`set_thinking_level { requestId, level }`。桥接返回关联的 `settings_result`，携带成功结果或可展示的失败原因。确认后的值从会话 `status` 更新，候选成功结果携带会话与模型标识。 |
| Pi 端口 | `AgentConnection` 复用 `listModels`／`setModel`，增加 `listThinkingLevels`／`setThinkingLevel` 并映射 `AgentState.thinkingLevel`。Pi 适配器将方法映射到 `get_available_models`、`set_model`、`get_available_thinking_levels`、`set_thinking_level`，有效值来自 `get_state`。 |

设置读取和修改通过 `ChatSession` 的空闲操作规则执行。宿主验证被选模型与档位来自当前连接的候选。模型设置成功后重读 `get_state` 和可选档位，因为换模型可能调整推理档位。`set_thinking_level` 的成功回执没有有效值字段，以后续 `get_state` 为准。设置失败显示 Pi 的错误，重连时重新读取确认状态。

## Key Technical Decisions

- Session 操作由顶部 React 控件发起，选择和改名复用 VS Code 工作台。这样可以直接沿用 002 的检索、取消和输入校验。
- Settings 在 Webview 展示模型列表和 Pi 针对当前模型报告的档位。`ChatSession` 与 Pi 端口统一处理设置，从页面返回对话时仍能显示同一会话的确认状态。
- 将提问回执绑定到发起它的页面和请求，让页面关闭、重开或编辑新草稿时，接收确认与清理草稿的规则可独立测试。
- 迁移时复用当前 CSP、净化允许列表和 VS Code 主题样式。将媒体样式、React 运行时和渲染库打进随扩展分发的资源，安装包用例核对辅助侧栏的实际渲染。 [当前规则](../../verification/reliability-checklist.md)

## Risks & Open Items

| 风险 | 验证方式 |
| --- | --- |
| 快照交接时漏掉增量，旧页面结果覆盖新页面，或提交成功清掉后来编辑的文字。 | 用受控消息测试重开、重复 `ready`、解绑、迟到回执与草稿版本。用 `fast-check` 生成合法的快照、增量、编辑和回执顺序，断言记录顺序及草稿保留规则。 |
| Settings 在切换模型或会话后显示过时档位。 | 用受控端口覆盖迟到结果、拒绝变更和模型切换后的档位调整。桌面用例用两个档位集合不同的回环模型核对页面与 Pi 实际值。 |
| React 构建入口切换后出现资源加载或现有测试定位问题。 | 在干净 VSIX 核对 `E2E-01/02/03` 与新增 Settings 用例。更新工作台驱动的控件定位，保留现有模型调用、扩展来源、会话文件和停止断言。 |
