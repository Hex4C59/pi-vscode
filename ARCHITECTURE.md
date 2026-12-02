# Pi for VS Code 当前架构

后续重构的分层、模块接口和验收标准见[目标架构](docs/architecture/target.md)。

## 系统概览

VS Code 辅助侧栏通过消息与扩展宿主通信。宿主通过 JSONL RPC 连接随包分发的 Pi 子进程，由 Pi 调用模型和执行工具。

[![系统架构图](docs/architecture/system-overview.png)](docs/architecture/system-overview.png)

[可编辑的 draw.io 源文件](docs/architecture/system-overview.drawio)

本图是从激活到模型调用的**运行链路**：请求经过谁、用什么协议传。它不表达代码依赖方向；`webview/` 能 import 什么、`host/vscode/` 不能碰 `host/pi/` 这类分层约束看[目标架构依赖图](docs/architecture/target.md#依赖方向)（两张图是不同视角，不是新旧版本）。

## 代码地图

宿主的依赖方向是 `extension.ts` → `host/vscode/chatView.ts` → `host/vscode/chatBridge.ts` → `session/chatSession.ts` → `session/agentPort.ts`。`session/chatSession.ts` 用 `session/transcript.ts` 生成记录，用 `session/sessionHistory.ts` 查询会话目录（由 `host/pi/piSessionHistory.ts` 实现）；插件设置经 `session/pluginCatalog.ts` 的端口交给 `host/pi/piPlugins.ts`；`host/pi/piAgent.ts` 实现端口，内部用 `host/pi/piRpc.ts` 收发 RPC；`host/pi/piLauncher.ts` 给 RPC 和原生终端同一份 Node、CLI 与环境。宿主与页面共用的运行时常量在 `src/shared/reference.ts`，`src/contracts/` 只放类型。构建分别打包宿主、Webview 和 Pi 写入审批扩展。 [扩展清单](package.json) · [构建配置](scripts/esbuild.mjs)

| 入口 | 职责 |
| --- | --- |
| [src/extension.ts](src/extension.ts) | 选择第一个工作区文件夹，从 `workspaceState` 读会话目标，组装启动器、会话、历史查询、插件服务和终端回调。 |
| [src/host/vscode/chatView.ts](src/host/vscode/chatView.ts) | 注册 Webview 视图、管理页面绑定，用 VS Code 打开选区位置和选择本地图片。 |
| [src/host/vscode/chatBridge.ts](src/host/vscode/chatBridge.ts) | 校验页面动作，接会话与工作台入口；绑定先发快照、只订阅一次，私有回执只回发起页面。 |
| [src/host/vscode/chatHtml.ts](src/host/vscode/chatHtml.ts) | 输出带 CSP 的 React 挂载点、样式和脚本地址。 |
| [src/host/vscode/selection.ts](src/host/vscode/selection.ts) | 从文件编辑器读取主选区的位置和缓冲区文字。 |
| [src/host/vscode/attachments.ts](src/host/vscode/attachments.ts) | 签发文件、选区与图片引用，校验工作区归属和图片内容，保存剪贴板快照并准备提问载荷。 |
| [src/host/vscode/diagnostics.ts](src/host/vscode/diagnostics.ts) | 把当前文件与工作区的诊断转成侧栏可选的引用项。 |
| [src/host/vscode/changePreview.ts](src/host/vscode/changePreview.ts) | 根据待答 ID 为此次审批的原文和拟写内容打开只读 Diff。 |
| [src/session/chatSession.ts](src/session/chatSession.ts) | 持有连接与持久会话目标，管轮次、待答提示、命令和错误条目，按阶段分流普通提问与运行中的插话和追加，向页面发快照与增量。 |
| [src/session/transcript.ts](src/session/transcript.ts) | 从 Pi 的条目沿活跃分支生成侧栏记录，配对工具调用并按 12,000 字符截断。 |
| [src/session/sessionHistory.ts](src/session/sessionHistory.ts) | 声明会话目标与目录查询接口，不依赖 Pi SDK。 |
| [src/session/agentPort.ts](src/session/agentPort.ts) | 单次连接的接口：状态    、历史、命令、模型、提问、停止、新会话、切换、改名、对话框应答和释放。 |
| [src/session/pluginCatalog.ts](src/session/pluginCatalog.ts) | 插件包目录端口：读取、安装、移除和更新，由 `host/pi/piPlugins.ts` 实现。 |
| [src/shared/reference.ts](src/shared/reference.ts) | 宿主与页面共用的引用上限、图片上限、诊断标签和引用文案。 |
| [src/host/pi/piAgent.ts](src/host/pi/piAgent.ts) | 实现 `AgentPort`，把 Pi 命令和事件映射成端口数据和事件。 |
| [src/host/pi/piSessionHistory.ts](src/host/pi/piSessionHistory.ts) | 用 Pi SDK 查询当前工作区的会话目录，解析会话目录配置。 |
| [src/host/pi/piRpc.ts](src/host/pi/piRpc.ts) | 管理 Pi 子进程，按 LF 分帧、按请求 ID 和命令名匹配响应，单独回应扩展弹窗。 |
| [src/host/pi/piLauncher.ts](src/host/pi/piLauncher.ts) | 按随包清单定位 CLI，从宿主 PATH 解析 Node，生成会话恢复参数并为 RPC 加载写入审批扩展。 |
| [src/host/pi/piPlugins.ts](src/host/pi/piPlugins.ts) | 串行调用独立 worker，读取、安装、移除和更新 Pi 插件包，返回按作用域归类的清单。 |
| [src/host/pi/piPluginsWorker.ts](src/host/pi/piPluginsWorker.ts) | 在 ESM 进程中通过 Pi SDK 读写 `settings.json`；本地来源移除前按作用域目录还原为绝对路径。 |
| [src/host/pi/toolPermissions.ts](src/host/pi/toolPermissions.ts) | 在 Pi 工具调用前应用只读、确认或自动模式；确认模式保留 `edit`、`write` 的写入前 Diff，写前复核原文。 |
| [src/host/pi/toolPermissionsProtocol.ts](src/host/pi/toolPermissionsProtocol.ts) | 约定启动模式、权限就绪事件和带调用 ID 的工具确认。 |
| [src/host/vscode/piTerminal.ts](src/host/vscode/piTerminal.ts) | 用终端启动参数打开原生 Pi 终端，并登记释放。 |
| [src/contracts/sidebar.ts](src/contracts/sidebar.ts) | 定义宿主与 Webview 共用的消息类型，含按请求 ID 匹配的提问、设置、命令候选和文件候选回执；只放类型，不放运行时值。 |
| [src/webview/main.tsx](src/webview/main.tsx)、[chatApp.tsx](src/webview/chatApp.tsx) | 取一次 Webview API，用 `createRoot` 挂载，组合会话、记录、设置和输入区。 |
| [src/webview/sidebarState.ts](src/webview/sidebarState.ts)、[useSidebar.ts](src/webview/useSidebar.ts) | 按 ID 合并记录、推进草稿版本、按请求匹配回执。先装监听再发 ready。 |
| [src/webview/composer.tsx](src/webview/composer.tsx)、[commandQuery.ts](src/webview/commandQuery.ts)、[fileReferenceQuery.ts](src/webview/fileReferenceQuery.ts) | 定位光标处的 `/` 命令和 `@` 文件查询，共用候选交互，处理截图粘贴、运行中的插话与追加模式、队列区、选区跳转、引用移除和输入法。 [侧栏样式](media/chat.css) |
| [src/webview/transcript/transcriptView.tsx](src/webview/transcript/transcriptView.tsx)、[dialogView.tsx](src/webview/dialogView.tsx) | 渲染净化后的 Markdown、工具卡片与待答提示。 |
| [src/webview/permissionPicker.tsx](src/webview/permissionPicker.tsx) | 在输入区显示所选与生效权限，空闲时可切换。 |
| [src/webview/sessionPicker.tsx](src/webview/sessionPicker.tsx)、[settingsView.tsx](src/webview/settingsView.tsx) | 顶部会话控件与插件设置页；设置页显示来源、作用域与安装路径，安装、移除和更新由独立插件状态驱动。 |

## 状态归属

本节是逐项归属的唯一事实源：[目标架构](docs/architecture/target.md#接口与状态归属)只写「谁能写哪一层」的原则，具体数据、存放位置和读取方式看这里。

- **Pi 子进程**持有模型上下文。侧栏按 Pi 的设置保存会话，启动时用 `--continue`、`--session` 或 `--session-id` 接续目标；项目扩展由 Pi 按项目信任决定是否加载，命令列表和待答提示都从 RPC 取。
- **Pi 连接**在 `PiRpc` 中持有进程、分帧缓冲和请求表，每个连接各自一份。会话切换或断开后，旧连接的迟到结果不得写回当前快照。
- **聊天记录**由会话的 `transcript` 持有：从 Pi 的持久条目沿活跃分支折叠，工具事件按调用 ID 更新。宿主快照和按记录 ID 的增量都从它生成，重开侧栏时用快照恢复。
- **扩展宿主**在 `ChatSession` 中维护侧栏记录、会话身份与标题、轮次、待答对话框和命令选择结果；当前会话目标存在 `workspaceState`。重开侧栏时，页面从宿主快照恢复记录和状态。
- **Webview** 用 `setState()` 保存草稿文字和所选引用，页面重建时用 `getState()` 恢复。文字和引用共用编辑版本，匹配的成功回执只清空提交时未再编辑的草稿。待确认的本次提交、候选展开状态和滚动位置是页面局部状态，不落盘。
- **引用**由宿主实例签发。页面仅保存标识和显示信息；图片缩略图按引用标识向宿主请求 data URL，预览只留在页面内存，重开页面后重新取。宿主保存选区坐标与快照、明确选中的图片路径，以及粘贴时校验过的截图字节。会话在 `working` 阶段读取文件的当前磁盘内容并按选择顺序拼接文字引用，剪贴板图片使用已保存的快照。选图与粘贴共用文件头检测，当前模型支持图片时通过 Pi 的 `prompt.images` 发送。更换宿主实例后需要重新添加附件。
- **粘贴截图**由输入框的 `paste` 事件触发，暂缓发送直至图片读取和签发完成。开始读取时推进草稿版本，旧提问的回执不会清空正在添加图片的草稿。宿主同时保留页面使用的剪贴板图片和本次签发的图片，用于页面回收期间的恢复。
- **设置**的确认值来自 `ChatSession` 的 `get_state`；候选从当前连接读取，成功回执带会话 ID，页面据此拒绝旧会话的迟到结果。模型与档位在输入区的模型面板修改，不再占用设置页。
- **插件设置**由 `ChatSession` 侧的 `PluginCatalog` 端口交给宿主 `PiPlugins`，后者串行交给独立 worker，使用 Pi SDK 读取用户级和当前项目级 `packages` 并执行安装、移除与更新。页面只保存最近一次成功清单、当前请求标识、操作名和错误；失败不清空清单。项目级写入依赖已激活工作区的项目信任，变更提示下次启动 Pi 生效。
- **队列**以 Pi 的 `queue_update` 为准。宿主只保留最近一次事件给的插话与追加文本，`agent_settled`、会话切换和断开时清空。普通提问只在空闲时提交，插话与追加只在运行中提交。停止全部先发 `clear_queue` 再发 `abort`，取回的文字通过 `draft_append` 接在页面草稿后。
- **命令候选**随当前 Pi 会话读取，和「＋ 命令」共用扩展命令目录。页面按请求 ID、会话 ID 和草稿版本接受候选。补全在页面替换命令名，再经提问路径提交执行。
- **工具权限**由工作区保存选择，`ChatSession` 分开记录所选和生效模式。启动参数把模式交给随包权限扩展，Pi 适配器确认就绪后才开放操作。空闲切换时等旧进程退出，再按明确的文件或 ID 目标恢复会话；未落盘的模型与推理档位在连接完成前恢复。只读只信任内置读取与搜索工具的来源，扩展同名覆盖仍需确认或被阻止。
- **写入审批**的批准对应 Pi 发出的确认 ID 和当次原文。宿主保留待答预览，侧栏只收到工具、路径和状态。Pi 核对磁盘字节后执行写入，原文变化时发出新的确认。
- **通用工具审批**以调用 ID 关联 Shell 和扩展工具，工具结算、停止、轮次收尾及断开使请求失效。停止时立即隐藏工具审批并先清队列，再发中止与取消，避免解除审批等待后启动同批已批准的工具。

## 验证入口

- 侧栏操作步骤和预期结果见[功能地图](docs/verification/feature-map.md)。
- 按改动范围选择回归用例见[可靠性清单](docs/verification/reliability-checklist.md)。
- 测试命令和运行环境见 [README 开发验证](README.md#开发验证)。
- `npm run check` 在类型检查之后运行 `scripts/check-architecture.mjs`，按[目标架构的依赖方向](docs/architecture/target.md#依赖方向)检查越层导入、契约运行时导出和循环引用。
