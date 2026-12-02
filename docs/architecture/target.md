# Pi for VS Code 目标架构

本文只写分层、依赖方向、状态归属与时序不变量。具体控件、像素要求和用户路径见[功能地图](../verification/feature-map.md)；每个文件的职责、逐项状态归属和当前依赖链见[当前架构](../../ARCHITECTURE.md)。

Pi for VS Code 的目标是从扩展使用 Pi 的会话、模型、工具、配置和第三方扩展。React 侧栏承载 RPC 能力，VS Code 的命令、Quick Pick 和文件选择器提供工作台入口。覆盖范围包括扩展打开的 VS Code 集成终端，依赖终端交互的功能在这里由随包分发的原生 Pi 运行。

每个窗口同时操作一个 Pi 会话，工作目录默认取第一个工作区文件夹。Pi 默认按自己的设置保存会话，临时模式显式使用 `--no-session`。每次恢复和切换都以 Pi 的会话标识和工作目录为准。功能覆盖以锁定的 Pi `1.6.0` 为基线。 [当前实现](../../ARCHITECTURE.md) · [Pi 版本锁定](../../package-lock.json)

## 依赖方向

迁移前 `AgentClient` 创建 `PiRpc`、处理 Pi 事件，并直接发出侧栏消息。把会话规则放进独立模块后，可以单独验证发送和停止的时序，Pi 的命令字段与侧栏的数据格式分别由两边的适配器处理。002 已按此拆出 `session/chatSession.ts`、`session/transcript.ts` 与 `session/sessionHistory.ts`，025 把插件目录端口补进 `session/`。

箭头表示源码导入方向，虚线表示仅类型导入。各模块声明接口，适配器实现接口，组装入口把实现交给对应模块。`extension.ts` 是唯一的组装点，其余模块不互相跨层取实现。图中每条边都对应实际存在的导入：`session/` 只通过 `import type` 引用契约，`host/pi/` 与 `host/vscode/` 都不直接引用对方，`webview/` 的运行时值只来自 `shared/`。

[![目标架构依赖图](target.png)](target.png)

[可编辑的 draw.io 源文件](target.drawio)

| 模块 | 允许导入的其他项目模块 | 可使用的运行环境 |
| --- | --- | --- |
| `src/extension.ts` | `host/`、`session/`、`shared/`、`contracts/`（仅类型） | VS Code 扩展宿主 |
| `src/session/` | 本目录、`shared/`、`contracts/`（仅 `import type`） | ECMAScript 标准库 |
| `src/shared/` | 本目录、`contracts/`（仅类型） | 浏览器与宿主都能运行的 ECMAScript 标准库 |
| `src/contracts/` | 本目录（仅类型） | 只放可序列化数据，没有运行时导出 |
| `src/host/pi/` | 本目录、`session/`、`shared/`、`contracts/`（仅类型） | Node.js、Pi RPC 类型和 Pi SDK |
| `src/host/vscode/` | 本目录、`session/`、`shared/`、`contracts/`（仅类型） | VS Code API、Node.js |
| `src/webview/` | 本目录、`shared/`、`contracts/`（仅 `import type`） | React、React DOM、浏览器 DOM、`acquireVsCodeApi()`、Markdown 渲染库 |

- **端口放在 `session/`。** `agentPort.ts` 声明单次连接，`sessionHistory.ts` 声明会话目录，`pluginCatalog.ts` 声明插件包目录。实现分别在 `host/pi/piAgent.ts`、`piSessionHistory.ts`、`piPlugins.ts`。
- **契约只放类型，共用运行时值放 `shared/`。** `ready`、`snapshot`、`entry` 这类消息只有类型；引用上限、图片上限、诊断标签和引用文案由 `shared/reference.ts` 提供，宿主与页面取同一份值。
- **方向由门禁检查，不靠口头约定。** `npm run check` 先跑 `tsc -p . --noEmit`，再跑 `scripts/check-architecture.mjs` 检查上表、`import type` 边界和项目内循环引用。违规时脚本逐条列出来源、目标和原因，并以非零状态退出。

## 模块与目录

本节只写目录边界与模块职责，每个文件的具体职责见[当前架构的代码地图](../../ARCHITECTURE.md#代码地图)。

```text
src/
  extension.ts
  contracts/
    sidebar.ts
  shared/
    reference.ts
  session/
    agentPort.ts
    chatSession.ts
    pluginCatalog.ts
    sessionHistory.ts
    transcript.ts
  host/
    pi/
      piAgent.ts
      piLauncher.ts
      piPlugins.ts
      piPluginsWorker.ts
      piRpc.ts
      piSessionHistory.ts
      toolPermissions.ts
      toolPermissionsProtocol.ts
      writeApprovalProtocol.ts
    vscode/
      attachments.ts
      changePreview.ts
      chatBridge.ts
      chatHtml.ts
      chatView.ts
      diagnostics.ts
      fencedText.ts
      piTerminal.ts
      selection.ts
  webview/
    main.tsx
    chatApp.tsx
    useSidebar.ts
    sidebarState.ts
    commandQuery.ts
    fileReferenceQuery.ts
    composer.tsx
    contextMenu.tsx
    dialogView.tsx
    modelPicker.tsx
    permissionPicker.tsx
    pluginPanel.tsx
    sessionPicker.tsx
    settingsView.tsx
    transcript/
      transcriptView.tsx
      executionGroup.tsx
      executionSteps.ts
      responseMarkdown.tsx
      codeBlock.tsx
      copyButton.tsx
      runActivity.tsx
```

| 模块 | 职责与不变量 |
| --- | --- |
| `extension.ts` | 选定工作区，读 `workspaceState` 的会话目标与权限，把启动器、会话、历史查询、插件目录和终端回调组装起来。只有这里能同时引用两侧适配器。 |
| `session/chatSession.ts` | 持有活跃连接、会话目标、轮次、队列、权限和待答表，裁决操作可用性。所有跨连接的迟到结果都以“当前连接是否还是发起时那条”判断，不靠时间戳。 |
| `session/transcript.ts` | 从 Pi 的持久条目沿活跃分支生成记录，累加助手增量并用最终消息校正；工具事件按调用 ID 更新，输出按当前 12,000 字符上限保留预览。 |
| `session/agentPort.ts` | 单次连接的接口：状态、历史、命令、模型、提问、停止、新会话、切换、改名、对话框应答和释放。只用普通数据，Pi 类型留在适配层。 |
| `session/sessionHistory.ts` | 声明会话目标与会话目录查询，不依赖 Pi SDK。 |
| `session/pluginCatalog.ts` | 声明插件包的读取、安装、移除和更新。操作按调用顺序串行，前一次失败不影响后续调用。 |
| `shared/reference.ts` | 引用上限、图片上限、诊断标签和引用文案。宿主和页面取同一份值，错误文案因此保持一致。 |
| `host/pi/piAgent.ts` | 实现 `AgentPort`，把 Pi 命令和事件映射成端口数据和事件。事件字段随 Pi 版本变化时只改这里。 |
| `host/pi/piRpc.ts` | 启停子进程、解码 UTF-8 并按 LF 分帧、按请求 ID 和命令名匹配响应；处理请求超时和退出，保留最近的 stderr。 |
| `host/pi/piLauncher.ts` | 为 RPC、包管理器和交互终端解析同版本的 Pi 入口与环境，按工作目录、会话目标和运行方式生成参数列表。 |
| `host/pi/piPlugins.ts`、`piPluginsWorker.ts` | 宿主侧串行排队，独立 ESM 进程通过 Pi SDK 读写设置。扩展宿主不直接加载 Pi 的 ESM SDK。 |
| `host/pi/piSessionHistory.ts` | 用 Pi SDK 的会话目录查询实现 `SessionHistory`。 |
| `host/pi/toolPermissions.ts`、`toolPermissionsProtocol.ts`、`writeApprovalProtocol.ts` | 随包分发并由 Pi 加载的扩展：在 `tool_call` 前应用只读、确认或自动模式，为 `edit`、`write` 计算写入前预览。协议文件只约定启动模式、就绪事件和确认字段。 |
| `host/vscode/chatView.ts`、`chatHtml.ts` | 建立和释放页面绑定，HTML 提供挂载点、脚本样式地址和 CSP。页面销毁时只释放绑定，会话仍由宿主保留。 |
| `host/vscode/chatBridge.ts` | 校验页面消息，分派会话、附件和插件动作，把工作台数据转成侧栏消息。私有回执只送回发起绑定。 |
| `host/vscode/attachments.ts`、`selection.ts`、`diagnostics.ts`、`fencedText.ts` | 签发文件、选区、诊断和图片引用，校验工作区归属与图片内容，在发送时提供文本和图片载荷。 |
| `host/vscode/changePreview.ts`、`piTerminal.ts` | 把待审阅内容注册为只读文档并用 `vscode.diff` 打开；用同一份启动参数打开原生 Pi 终端。 |
| `contracts/sidebar.ts` | 跨 Webview 边界的动作、快照、记录更新和操作结果，只放可序列化类型。 |
| `webview/main.tsx`、`chatApp.tsx` | 取一次 Webview API 挂载应用，组合记录、运行状态、面板和输入区，按宿主给出的可用性决定控件状态。 |
| `webview/useSidebar.ts`、`sidebarState.ts` | 先监听再发 `ready`；按记录 ID 合并增量，按请求 ID、会话 ID 和草稿版本过滤迟到结果。 |
| `webview/composer.tsx`、`commandQuery.ts`、`fileReferenceQuery.ts`、`contextMenu.tsx` | 受控输入、`/` 与 `@` 候选、附件区和提交。候选只在当前查询与当前输入仍匹配时生效。 |
| `webview/modelPicker.tsx`、`permissionPicker.tsx`、`sessionPicker.tsx`、`settingsView.tsx`、`pluginPanel.tsx`、`dialogView.tsx` | 侧栏的交互面板。确认值来自宿主状态，页面只保存候选、请求标识和本地展开状态。 |
| `webview/transcript/` | 聊天记录与工具步骤渲染：Markdown 先净化，工具内容保持纯文本，代码块可展开与复制。 |

Pi 升级涉及命令或事件字段时，适配在 `host/pi/` 完成。发送、停止、重置的时序在 `session/` 调整。草稿键盘交互与渲染在 `webview/` 调整。会话层可以通过可控的假 Agent 连接测试这些时序。

## Pi 功能覆盖

覆盖目标是每类 Pi 能力都有可从扩展进入的入口。以随包版本的 `docs/rpc-commands.md`、`docs/slash-commands.md`、`docs/cli.md` 和 `docs/rpc-extension-ui.md` 为验收依据。升级 Pi 时对照这些文档更新下表。

| 能力 | 侧栏与 VS Code 入口 | Pi 原生入口 |
| --- | --- | --- |
| 对话、图片、工具与执行 | `prompt`、`steer`、`follow_up`、队列控制、停止、重试、工具流式输出。显式运行的 `bash` 命令及其输出由 Pi 处理。 | 终端编辑器的快捷键、终端粘贴和原生交互。 |
| 模型、推理与配置 | 用 `get_available_models` 和 `get_available_thinking_levels` 读取选项，用 `set_model` 和 `set_thinking_level` 提交选择；入口在输入区的模型浮窗。自定义提供方随 Pi 扩展注册。 | `/login`、`/logout`、`/scoped-models`、终端的 `/settings`、`/llama` 和各提供方的原生认证。 |
| 会话、分支与上下文 | 新建、选择历史并恢复、改名、读会话树、显示上下文与用量、压缩。分支与克隆仍在规划，见文末未覆盖能力。 | `/tree` 的原生分支导航和摘要选择、`/import`、会话选择器的管理操作。 |
| 导出、复制与共享 | 复制最后一条助手回复，由 VS Code 写入剪贴板。JSONL 与 HTML 导出仍在规划。 | JSONL 导出、`/share`、`/bug`，沿用 Pi 的内容预览和提交步骤。 |
| 技能、模板、扩展与包 | `get_commands` 提供当前会话的命令目录，`prompt` 执行已发现的命令。设置页管理插件包的安装、卸载和更新。 | `pi config`、`/trust`、`/reload` 复用同一份 Pi 配置。 |
| MCP、界面与快捷键 | 复用 Pi 当前配置下的 MCP、工具搜索和已激活的工具，侧栏按消息展示结果。 | `/mcp` 的认证、重连和配置，Pi 主题、终端按键、自定义终端组件、`/hotkeys`、`/changelog` 和 `/quit`。 |
| 启动与版本 | 启动配置使用 Pi 的模型、资源和工具参数，例如 `--extension`、`--skill` 和 `--tools`。随包 Pi 随 VS Code 扩展更新。 | 用同一 Pi CLI 打开帮助、查看版本、刷新模型目录，以及按需运行单次 `--print` / `--mode json`。 |

## 第三方 Pi 扩展

**装载和执行由真实 Pi 负责。** 两种运行方式使用同一个随包 Pi 版本，继承当前 Pi 用户目录和工作目录的配置。Pi 装载用户扩展、项目 `.pi/extensions` 以及通过 npm、Git 或本地路径配置的包，负责扩展工具、命令、提供方、生命周期和会话自定义条目。VS Code 工作区信任负责扩展能否启动，Pi 项目信任负责项目资源能否装载。RPC 依照 Pi 的信任决策运行，用户可通过原生 `/trust` 管理该目录的决策。第三方代码以 Pi 进程的系统权限执行，包的安装和信任决策由用户发起。

**命令和界面按 Pi 的实际能力接入。** 打开命令选择器时查询 `get_commands`，使用 Pi 返回的命令名、描述和来源。已注册命令交给 `prompt` 处理并区分 `handled`、`queued` 和 `started`。侧栏单独展示 `extension_error` 的来源和错误内容，命令返回 `handled` 时也能看到执行错误。命令能否在侧栏完成取决于扩展使用的 UI 方法。用户可从侧栏或 VS Code 命令面板选择「在 Pi 终端中打开」。

**把 RPC 支持的交互映射到侧栏。** `select`、`confirm`、`input` 和 `editor` 通过 `extension_ui_request` 到达，侧栏显示待答提示和对话框，并用同一请求 ID 发送一次 `extension_ui_response` 回答或取消。`notify` 显示为通知，`setStatus` 更新侧栏状态区，文本 `setWidget` 按 Pi 指定的位置显示在输入框上方或下方。状态与文本组件按 Pi 的键更新或清除。`setTitle` 和 `set_editor_text` 更新标题和草稿。Pi 开始读取 RPC 输入后，对话框可以在等待 `prompt` 或会话切换结果期间应答。页面重建从快照恢复有效请求，连接或会话失效时清理待答请求。Pi 保有扩展的原始会话数据，侧栏消息携带渲染需要的内容。

**首次启动有一个 RPC 时序限制。** Pi 1.6.0 在注册 stdin 读取前会等 `session_start` 完成。在该钩子里等待对话框回答会使 RPC 无法就绪，带超时的对话框只能在 Pi 自行返回默认值后继续启动。非阻塞的通知、状态和文本组件可以在启动时送达。连接失败时，侧栏显示启动诊断并提供原生 Pi 终端入口，由终端处理启动钩子的对话框。

**终端交互由原生 Pi 渲染。** Pi 1.6.0 的 `ctx.ui.custom()` 在 RPC 模式返回 `undefined`，终端输入与组件工厂依赖 TUI。自定义组件、渲染器和快捷键在扩展打开的真实 Pi 终端中运行。终端入口与侧栏使用同一套会话和配置，无需先建立 RPC 连接。

### 在 Webview 管理第三方扩展

设置页显示来源、个人或项目范围、启停配置和应用进度。Webview 提交所选项和动作，`chatBridge` 分派给 `session/pluginCatalog.ts` 声明的端口，由 `host/pi/piPlugins.ts` 执行。

`piPlugins.ts` 不直接加载 Pi 的 ESM SDK：每次操作把请求交给 `piPluginsWorker.mjs` 这个独立 ESM 进程，由它调用 `SettingsManager` 与 `DefaultPackageManager`，只回一条 JSON 结果。宿主据此判断成功、失败和清单，并用内部队列保证同一时间只有一个操作在改设置。

| 操作 | Pi 中的变更 |
| --- | --- |
| 读取 | worker 用 `SettingsManager` 读取用户级和当前项目级的 `packages`，交给 `DefaultPackageManager` 解析安装路径。缺失包的安装会被跳过，清单仍然完整。 |
| 安装 | 把来源和作用域交给 `DefaultPackageManager.installAndPersist`，项目范围使用本地安装语义，随后 `flush` 设置。 |
| 移除 | 先按作用域基准目录把本地来源还原成绝对路径，再解析并移除，保留源文件；非本地来源原样提交。 |
| 启用、关闭 | 用 `SettingsManager` 保存资源过滤规则。包内扩展按相对路径配置，独立文件使用对应范围的路径规则。开关保留安装记录和其它配置。项目可继承个人设置，也可在项目范围覆盖单个扩展。 |

项目操作遵守 Pi 的项目信任决定。包变更保存后，侧栏区分「已保存」和「已应用」。用户点「应用插件变更」时，宿主在会话空闲后重启受管 RPC，接续已保存的会话，并刷新命令和模型清单。临时会话在下次启动时应用变更，侧栏保留当前上下文。受管终端接管时，侧栏在终端退出后恢复连接并应用配置。

## React 侧栏

编辑器上下文、改动审阅和命令候选参考两款 VS Code 扩展的公开文档。 [Claude Code for VS Code](https://code.claude.com/docs/en/vs-code) · [Codex IDE](https://learn.chatgpt.com/codex/ide) · [Codex IDE 斜杠命令](https://learn.chatgpt.com/docs/ide/slash-commands)

### 布局与输入

控件清单、尺寸、键盘路径与截图要求见[功能地图](../verification/feature-map.md)，本节只保留必须成立的行为：

- **标题与会话**：标题显示 Pi 返回的会话名，未命名时显示会话标识。切换确认后，标题、会话标识和历史一起更新；扩展取消切换时保留当前快照。
- **草稿与引用**：草稿文字和引用共用编辑版本。只有提交后未再编辑且匹配的成功回执才清空两者；失败、超限或读取错误保留草稿和附件并提示原因。
- **异步结果作用域**：命令、文件、设置和图片查询都带请求标识；宿主一并核对工作区与会话，页面再核对查询文本和草稿版本。只应用仍匹配当前输入的结果。
- **候选交互**：`/` 与 `@` 只在光标位置决定的范围补全，补全保留参数和引用；输入法组词期间不抢占按键。需要原生界面的已知命令提供 Pi 终端入口。
- **模型与档位**：候选来自当前连接，提交后以 Pi 的 `get_state` 为准。旧会话的迟到回执不改当前候选，页面也不会在等待期间重复提交。

### 运行状态与队列

输入区附近显示生成、工具执行、等待回答、自动重试和压缩状态。待答请求优先显示，以便用户找到正在阻塞本轮的操作。工具卡片保留流式输出、失败原因和 Pi 提供的执行时长。

运行时提供「插话」和「完成后发送」，分别调用 `steer` 和 `follow_up`。队列以 Pi 的 `queue_update` 为准，宿主只保留最近一次事件给的两类文本，`agent_settled`、会话切换和断开时清空。清空队列后，侧栏可供用户取回 Pi 返回的待发文字。

### 工具权限

- 「只读工具」允许 Pi 的内置读取、搜索和列表工具，阻止其他工具调用。
- 「改动前确认」允许相同的只读工具。写入、运行命令和其余工具执行前显示工具名与调用参数，等待用户批准或拒绝。
- 「自动执行」沿用 Pi 的工具配置和扩展行为。

宿主用启动参数为受管 Pi 指定权限模式，并通过 `--extension` 装载随包提供的审批扩展。审批扩展在启动时报告生效的模式，在 Pi 的 `tool_call` 事件上执行策略。确认通过 RPC 对话框返回，拒绝时 Pi 阻止该次工具执行。权限选择作用于经 Pi 工具管线发起的模型工具调用和嵌套调用。Pi 项目信任控制项目扩展的装载，扩展代码使用 Pi 进程的系统权限。

切换权限模式时，宿主区分已选择和已应用的模式，在会话空闲时接续同一个持久会话并应用新的启动参数。临时会话保留当前上下文，新模式从下一次启动生效。受管终端使用相同的启动权限，由 Pi 原生界面处理确认。

### 改动审批与审阅

审批卡显示工具、参数和已知的目标文件，提供「允许」和「拒绝」。原生 `edit` 与 `write` 的审批卡增加「查看 Diff」。Pi 原生 `edit` 的 Diff 属于写入后的工具结果。写入前的预览由随包提供的审批扩展在 `tool_call` 阶段根据当前文件计算，再由 Pi 适配器关联到待答请求。侧栏使用请求标识让宿主打开只读 Diff，批准和拒绝仍通过 RPC 对话框应答。

批准绑定本次调用的参数和审阅时的文件内容。实际写入前核对参数与文件内容。任一变化都会使旧批准失效，按新内容生成预览并等待重新确认。每个待答请求只能应答一次：重复、已结算和未知请求标识都不产生第二次写入。

### 页面状态与构建

`useSidebar` 先安装 `message` 监听，再发 `ready`，组件卸载时移除监听。它用 `useReducer` 处理宿主快照和增量。快照替换页面中的历史与会话状态，增量按记录 ID 合并。`TranscriptView` 用记录 ID 作为 React 的 `key`，流式更新同一张工具卡片时保留展开状态。

`useSidebar` 通过 Webview API 读写草稿，按请求 ID 处理提问的接受结果。`ChatApp` 根据宿主给出的操作可用性、草稿和待确认提交来决定控件是否可用。提交成功只清除与本次提交匹配的草稿及附件。

`tsconfig.json` 和 `tsconfig.test.json` 纳入 `.tsx` 文件，使用 `react-jsx`。`scripts/esbuild.mjs` 以 `src/webview/main.tsx` 为浏览器入口，使用自动 JSX 转换，将 React、React DOM 和 Markdown 渲染库一起打包到 `out/chat.js`。审批扩展和插件 worker 各有独立构建入口，分别供 Pi 子进程和宿主调用。宿主 HTML 加载随扩展分发的脚本和样式，CSP 限定可加载的资源。

## 接口与状态归属

每条数据只有一个写入方，其余模块只读快照或订阅增量。下面只写这条原则，以及谁有权写哪一层；具体到每个字段的归属、保存在哪里、怎么读，见[当前架构的「状态归属」](../../ARCHITECTURE.md#状态归属)。

| 层 | 唯一写入方 | 其他层的读取方式 |
| --- | --- | --- |
| Pi 运行时 | Pi 进程与 Pi SDK。模型上下文、认证、包配置、工具执行和持久会话都在这里。 | RPC、Pi SDK、插件 worker 和原生终端。扩展不直接改 Pi 的文件或内存。 |
| 单次连接 | 该连接的 `PiRpc`，持有进程、分帧缓冲和请求表。 | 只有实现 `AgentPort` 的 `host/pi/piAgent.ts` 调用传输接口。 |
| 会话 | `ChatSession`，持有活跃身份、轮次、队列、权限、待答对话框、插件清单和操作可用性。 | 快照与变更订阅。已交出的值是只读的，后续变化生成新值。 |
| 记录 | 会话的 `transcript`，从持久条目和当前事件折叠出侧栏记录。 | 快照，或按记录 ID 合并增量。 |
| 宿主资源 | `host/vscode/`，持有人签发后的附件内容、选区快照和待审阅预览。 | 页面只拿到标识和显示信息，内容在提交或打开时向宿主取。 |
| 页面 | 当前 Webview，持有草稿、选中的附件、待确认提交和滚动位置。 | `getState()` / `setState()` 只保存草稿与有效附件标识，其余是局部状态。 |

- **写入方不跨层落盘。** 页面不写 Pi 的文件，宿主不改页面的草稿，Pi 不改侧栏记录。跨层只能通过上表的读取方式，不能反向写。
- **端口以单次连接为单位。** `AgentPort.open` 接收事件监听函数，用组装时提供的工作目录打开连接，返回命令方法和释放方法。命令确认通过返回值交付，流式事件与连接退出通过监听函数交付。接口使用普通数据，Pi RPC 类型由 `host/pi/` 使用。
- **会话公开指令、快照和订阅。** `connect`、`submitPrompt`、`stop`、`newSession`、`chooseModel`、`answerDialog` 发起操作。`getSnapshot` 返回当时的历史和状态，`subscribe` 返回解绑函数。模型和档位由输入区的模型浮窗读取会话提供的候选，工作台的 Quick Pick 复用同一组会话接口。
- **契约只有类型，共用取值只有一份。** `ready`、`prompt`、`stop` 等是用户动作，`snapshot`、`status`、`entry`、`draft` 和 `prompt_result` 是宿主输出。限额、诊断标签和引用文案从 `shared/reference.ts` 取，宿主与页面不会各自维护一份。Pi 请求设置草稿时，桥接层向当前绑定发送一次草稿更新。

## 生命周期与时序

| 路径 | 必须成立的规则 |
| --- | --- |
| 打开或重开侧栏 | 桥接收到 `ready` 后，在同一回调中先发当前快照，再为该绑定订阅一次增量，随后调用 `connect`。解绑会移除订阅。重复 `ready` 只补状态，不重复订阅。异步指令结果回传给仍有效的原绑定。 |
| 连接 | 有工作目录且尚无连接时启动 Pi，启动前注册事件监听。收到 `get_state` 并同步会话标识、记录和可用命令后开放操作。握手超时或进程提前退出时清理连接和待答请求，保留目标会话。诊断显示最近的 stderr 和启动时遇到的扩展 UI 方法。用户可直接用目标工作目录和已保存的会话打开原生 Pi。缺少受支持工作区时显示原因。 |
| 发送、插话和排队 | 空闲时接受普通提问，生成中可选择插话或排队。空闲和生成中都可用 `prompt` 运行已发现的扩展命令。桥接带请求 ID 返回 Pi 的接收结果，页面只清除与成功提交匹配的草稿及附件。 |
| 流式回复结束 | Pi 适配器将 `agent_settled` 映射为轮次收尾。正常轮次收尾并完成提问接受流程后恢复空闲。`handled` 且无活跃轮次时可在命令确认后直接恢复空闲。 |
| 停止 | 只有 `running` 阶段响应停止。先进入 `stopping` 并记下本轮待答请求，普通提问的 `abort` 在接受请求结算后发往当前连接，扩展命令的对话框应答与中止走独立通道。「停止全部」先 `clear_queue` 再 `abort`，最后取消工具审批，避免解除等待后启动同批已批准的工具。 |
| 新建、恢复或切换会话 | 侧栏发起的切换在空闲时串行处理。Pi 确认成功且未取消后，读取活跃身份和历史，并刷新命令目录。扩展命令也可切换会话，通过 `handled` 结算后的 Pi 状态和历史同步侧栏。异步结果以当前连接和会话身份为准。跨目录恢复通过 Pi 的原生选择处理，按目标目录加载对应配置。 |
| 应用插件变更 | 只有会话空闲且没有等待中的提问或审批时才允许。先记录当前插件修订号和会话 ID，重启受管 RPC 并按原目标恢复，再核对会话没有变化后刷新命令，修订号未变才清除「下次启动生效」。 |
| 由侧栏切到 Pi 终端 | 会话空闲后记录已保存的会话文件、工作目录和启动选项，等 RPC 进程退出，再以 `--session` 打开同一文件。终端接管期间，侧栏展示接管状态并暂停会话写入。尚未落盘的会话可由用户选择在终端另开会话。交接在当前窗口管理的 RPC 与终端之间串行进行。 |
| 从 Pi 终端回到侧栏 | 等终端里的 Pi 退出，再由用户为交接的会话文件启动 RPC。用 Pi 当前记录重建快照并刷新命令。终端内新建或切换到的其它会话可从会话目录选择恢复。 |
| 断开和关闭 | 进程退出使等待中的 RPC 请求失败。侧栏保留最近快照并显示离线状态，恢复时优先接续已保存的会话。临时会话重新连接后使用新的上下文。窗口管理自己启动的 Pi 进程、插件 worker 和终端的释放。 |

工作区范围在 VS Code 接入层检查。选区和文件引用限于 Pi 使用的工作区根目录，清单维持对受信任且非虚拟工作区的支持声明。HTML 由宿主设置 CSP，助手 Markdown 在 Webview 净化，其链接限 HTTP(S)，工具内容使用纯文本。[可靠性清单 R-05/R-06](../verification/reliability-checklist.md)

## 迁移与验收

001–024 已交付，每步的范围和证据见[增量索引](../increments/README.md)。本节只列当前门禁与尚未覆盖的能力。

**每批改动都要过的门禁**

1. `npm run check`：类型检查加依赖门禁。门禁按「依赖方向」的规则表报出越层导入、契约运行时导出和循环引用。
2. `npm test`：集成与属性测试。属性用例覆盖分帧、轮次时序、队列、审批应答、草稿与引用回执；`npm run test:property` 可单跑。失败时保留 `seed`、`path` 和最小反例。
3. [功能地图](../verification/feature-map.md)里对应的用户路径，必要时用 `npm run test:e2e -- -t '<用例 ID>'` 跑桌面用例；不跑桌面用例时用 `--record-none` 留证。
4. 目录或分层变化同步更新本文、[当前架构](../../ARCHITECTURE.md)、语法备忘和[可靠性清单](../verification/reliability-checklist.md)的定位。

**尚未覆盖的能力**（规划未消化，不按已实现处理）

| 能力 | 现状 |
| --- | --- |
| `/fork` 消息分支与克隆 | 只支持恢复和切换，记录里没有「在此分支」。 |
| `export_html` 与 JSONL 导出 | 侧栏只复制最后一条回复，导出仍走 Pi 原生入口。 |
| 自动压缩、自动重试开关 | 现有界面显示 Pi 的压缩与重试状态，不提供开关。 |
| 单文件扩展启停 | 设置页管理包级安装与移除，未提供按扩展文件的过滤界面。 |
| 上下文用量估算 | 依赖 Pi 的 `get_state` 与消息元数据；缺失时侧栏显示「—」。 |

- **状态属性。** 用 `tests/property/` 的可控连接生成合法的提问确认、队列更新、轮次收尾、停止、断开、重连和终端交接顺序。断言普通提问只能在空闲时提交，`abort` 晚于接受请求结算，停止全部先 `clear_queue` 再 `abort`，旧连接的完成结果对当前快照无影响，同一窗口的 RPC 和终端在交接时串行持有会话。对补全查询和提问确认生成乱序结果，断言旧候选不会覆盖当前输入，成功确认只清理对应的草稿和附件。
- **依赖检查。** `scripts/check-architecture.mjs` 用 TypeScript 的 AST 判断每条的导入是类型还是运行时，对照规则表检查跨层引用、契约运行时导出和项目内循环。反例（`session → host/pi`、`webview → host/vscode`、契约里的 `export const`）固定在 `tests/integration/architecture.test.ts`。宿主和页面分别构建为 `out/extension.js` 和 `out/chat.js`。
