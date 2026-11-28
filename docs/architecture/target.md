# Pi for VS Code 目标架构

Pi for VS Code 的目标是从扩展使用 Pi 的会话、模型、工具、配置和第三方扩展。React 侧栏承载 RPC 能力，VS Code 的命令、Quick Pick 和文件选择器提供工作台入口。覆盖范围包括扩展打开的 VS Code 集成终端，依赖终端交互的功能在这里由随包分发的原生 Pi 运行。

每个窗口同时操作一个 Pi 会话，工作目录默认取第一个工作区文件夹。Pi 默认按自己的设置保存会话，临时模式显式使用 `--no-session`。每次恢复和切换都以 Pi 的会话标识和工作目录为准。功能覆盖以锁定的 Pi `1.6.0` 为基线。 [当前实现](../../ARCHITECTURE.md) · [Pi 版本锁定](../../package-lock.json)

## 依赖方向

迁移前 `AgentClient` 创建 `PiRpc`、处理 Pi 事件，并直接发出侧栏消息。把会话规则放进独立模块后，可以单独验证发送和停止的时序，Pi 的命令字段与侧栏的数据格式分别由两边的适配器处理。002 已按此拆出 `session/chatSession.ts`、`session/transcript.ts` 与 `session/sessionHistory.ts`。

箭头表示源码导入方向，虚线表示仅类型导入。图中的「会话与资源」对应 `session/` 和 `resources/`。各模块声明接口，Pi 适配器实现接口，组装入口把实现交给对应模块。

[![目标架构依赖图](target.png)](target.png)

[可编辑的 draw.io 源文件](target.drawio)

| 模块 | 允许导入的其他项目模块 | 可使用的运行环境 |
| --- | --- | --- |
| `src/extension.ts` | `host/vscode/`、`host/pi/`、会话与资源模块的公开入口 | VS Code 扩展宿主 |
| `src/session/` | 会话模块内的文件 | ECMAScript 标准库 |
| `src/resources/` | 资源模块内的文件 | ECMAScript 标准库 |
| `src/host/pi/` | `session/agentPort.ts`、`session/sessionHistory.ts` 和 `resources/resourcePort.ts` 声明的接口与数据类型 | Node.js、Pi CLI、Pi RPC 类型和 Pi SDK |
| `src/host/vscode/` | `session/chatSession.ts`、`session/sessionHistory.ts`、`resources/resourceCatalog.ts` 的公开接口和 `contracts/sidebar.ts` | VS Code API、Node.js |
| `src/contracts/sidebar.ts` | 无 | 可序列化的类型声明 |
| `src/webview/` | `contracts/sidebar.ts`，通过 `import type` | React、React DOM、浏览器 DOM、`acquireVsCodeApi()`、Markdown 渲染库 |

## 目录与职责

```text
src/
  extension.ts
  session/
    chatSession.ts
    transcript.ts
    sessionHistory.ts
    agentPort.ts
  resources/
    resourceCatalog.ts
    resourcePort.ts
  host/
    pi/
      piLauncher.ts
      piAgent.ts
      piResources.ts
      piRpc.ts
      toolPermissions.ts
    vscode/
      chatView.ts
      chatBridge.ts
      chatHtml.ts
      piTerminal.ts
      selection.ts
      attachments.ts
      changePreview.ts
  contracts/
    sidebar.ts
  webview/
    main.tsx
    chatApp.tsx
    useSidebar.ts
    sessionPicker.tsx
    settingsView.tsx
    composer.tsx
    transcript/
      transcriptView.tsx
      executionGroup.tsx
      executionSteps.ts
    dialogView.tsx
    resourcesView.tsx
```

| 模块 | 职责 |
| --- | --- |
| `extension.ts` | 选定工作区，组装会话、资源目录、侧栏和终端入口。扩展激活的生命周期管理活跃连接与视图绑定。 |
| `session/chatSession.ts` | 管理窗口的活跃会话、轮次、队列、会话设置、工具权限和待答对话框，裁决操作可用性和会话交接。 |
| `session/transcript.ts` | 以 Pi 的持久历史为基础生成侧栏记录，累加助手增量并用最终消息校正内容。工具事件按调用 ID 更新，输入和输出按当前的 12,000 字符上限保留预览。 |
| `session/sessionHistory.ts` | 提供会话目录、树和历史的查询接口，使用 Pi 的会话标识定位恢复、切换和分叉的目标。 |
| `session/agentPort.ts` | 声明活跃会话的连接、提问、模型、会话切换和交互接口，以及会话消费的事件。 |
| `resources/resourceCatalog.ts`、`resourcePort.ts` | 提供当前会话的命令目录和第三方资源管理接口，按用户选定的范围串行处理安装、卸载及启停。 |
| `host/pi/piLauncher.ts` | 为 RPC、包管理 CLI 和交互终端解析同版本的 Pi 入口和环境，按工作目录、会话目标与运行方式生成参数列表。 |
| `host/pi/piAgent.ts`、`piResources.ts` | 把会话和资源接口映射到 Pi。活跃会话的命令查询复用同一个连接。会话目录用官方 `SessionManager.list` 查询。安装、卸载和更新调用 Pi CLI，资源清单及启停配置用 Pi SDK。 |
| `host/pi/piRpc.ts` | 启停子进程、解码 UTF-8 并按 LF 分帧、按请求 ID 和命令名匹配响应。处理请求超时和进程退出，收集最近的 stderr。 |
| `host/pi/toolPermissions.ts` | 随包分发并由 Pi 加载的扩展，通过 `tool_call` 处理工具权限，在工具执行前阻止调用、生成待审阅的改动或等待确认。 |
| `host/vscode/chatView.ts`、`chatHtml.ts` | 建立和释放页面绑定。HTML 模板提供 React 挂载点 `#root`、脚本与样式地址和 CSP。 |
| `host/vscode/chatBridge.ts` | 校验 Webview 消息，分派会话和资源操作，将会话与扩展 UI 数据转换为侧栏消息。通过 VS Code Quick Pick 和文件选择器接入工作台交互。 |
| `host/vscode/piTerminal.ts` | 用组装入口提供的启动参数打开原生 Pi 集成终端，报告终端退出，配合会话模块完成接管和恢复。 |
| `host/vscode/selection.ts` | 跟踪最近的编辑器，从当前会话工作目录所属的工作区读取选区，记录所选文本、相对路径和行号。打开选区引用时校验工作区归属。 |
| `host/vscode/attachments.ts` | 校验通过文件选择器、工作区搜索、选区、粘贴或拖入添加的附件，分配附件标识，在发送时提供文本和图片内容。 |
| `host/vscode/changePreview.ts` | 将待审阅的文件内容注册为只读文档，由 `vscode.diff` 打开当前审批的并排预览。 |
| `contracts/sidebar.ts` | 定义跨 Webview 边界的动作、快照、记录更新和操作结果。由桥接层转换会话的公开数据，宿主与页面同步更新契约。 |
| `webview/main.tsx`、`chatApp.tsx` | 入口获取一次 Webview API，用 `createRoot` 挂载 `ChatApp`。`ChatApp` 组合记录、运行状态、扩展组件、对话框和输入区，通过 props 向组件传递数据和操作。 |
| `webview/useSidebar.ts` | 集中收发页面消息，维护页面对会话状态的副本、草稿和待确认的提交。 |
| `webview/sessionPicker.tsx`、`settingsView.tsx` | 在侧栏顶部展示当前会话，提供历史检索、新建、恢复和重命名入口。设置页显示当前模型、推理档位、队列、压缩、重试和第三方扩展管理。 |
| `webview/composer.tsx`、`transcript/transcriptView.tsx`、`dialogView.tsx` | `Composer` 用受控输入处理草稿、附件、权限选择、候选补全和提交，提供模型与推理档位的快捷操作。`TranscriptView` 渲染聊天记录和工具卡片，净化助手 Markdown。`DialogView` 显示审批卡并收集对话框回答。 |
| `webview/resourcesView.tsx` | 展示第三方包、包内扩展和独立扩展，提供安装、卸载、启用和关闭入口，显示配置已保存或等待重新加载的状态。 |

Pi 升级涉及命令或事件字段时，适配在 `host/pi/` 完成。发送、停止、重置的时序在 `session/` 调整。草稿键盘交互与渲染在 `webview/` 调整。会话层可以通过可控的假 Agent 连接测试这些时序。

## Pi 功能覆盖

覆盖目标是每类 Pi 能力都有可从扩展进入的入口。以随包版本的 `docs/rpc-commands.md`、`docs/slash-commands.md`、`docs/cli.md` 和 `docs/rpc-extension-ui.md` 为验收依据。升级 Pi 时对照这些文档更新下表和验证用例。

| 能力 | 侧栏与 VS Code 入口 | Pi 原生入口 |
| --- | --- | --- |
| 对话、图片、工具与执行 | `prompt`、`steer`、`follow_up`、队列控制、停止、重试、工具流式输出。显式运行的 `bash` 命令及其输出由 Pi 处理。 | 终端编辑器的快捷键、终端粘贴和原生交互。 |
| 模型、推理与配置 | 用 `get_available_models` 和 `get_available_thinking_levels` 读取选项，用 `set_model` 和 `set_thinking_level` 提交选择。Settings 也可配置插话与排队方式、自动压缩和自动重试。自定义提供方随 Pi 扩展注册。 | `/login`、`/logout`、`/scoped-models`、终端的 `/settings`、`/llama` 和各提供方的原生认证。 |
| 会话、分支与上下文 | 新建、选择历史并恢复、改名、分叉、克隆、读会话树、显示上下文与用量、压缩。 | `/tree` 的原生分支导航和摘要选择、`/import`、会话选择器的管理操作。 |
| 导出、复制与共享 | `export_html`、复制最后一条助手回复，由 VS Code 提供目标路径和剪贴板。 | JSONL 导出、`/share`、`/bug`，沿用 Pi 的内容预览和提交步骤。 |
| 技能、模板、扩展与包 | `get_commands` 提供当前会话的命令目录，`prompt` 执行已发现的命令。React 的 Pi 扩展管理页提供包的安装、卸载、更新以及扩展的启用和关闭。 | `pi config`、`/trust`、`/reload` 复用同一份 Pi 配置。 |
| MCP、界面与快捷键 | 复用 Pi 当前配置下的 MCP、工具搜索和已激活的工具，侧栏按消息展示结果。 | `/mcp` 的认证、重连和配置，Pi 主题、终端按键、自定义终端组件、`/hotkeys`、`/changelog` 和 `/quit`。 |
| 启动与版本 | 启动配置使用 Pi 的模型、资源和工具参数，例如 `--extension`、`--skill` 和 `--tools`。随包 Pi 随 VS Code 扩展更新。 | 用同一 Pi CLI 打开帮助、查看版本、刷新模型目录，以及按需运行单次 `--print` / `--mode json`。 |

## 第三方 Pi 扩展

**装载和执行由真实 Pi 负责。** 两种运行方式使用同一个随包 Pi 版本，继承当前 Pi 用户目录和工作目录的配置。Pi 装载用户扩展、项目 `.pi/extensions` 以及通过 npm、Git 或本地路径配置的包，负责扩展工具、命令、提供方、生命周期和会话自定义条目。VS Code 工作区信任负责扩展能否启动，Pi 项目信任负责项目资源能否装载。RPC 依照 Pi 的信任决策运行，用户可通过原生 `/trust` 管理该目录的决策。第三方代码以 Pi 进程的系统权限执行，包的安装和信任决策由用户发起。

**命令和界面按 Pi 的实际能力接入。** 打开命令选择器时查询 `get_commands`，使用 Pi 返回的命令名、描述和来源。已注册命令交给 `prompt` 处理并区分 `handled`、`queued` 和 `started`。侧栏单独展示 `extension_error` 的来源和错误内容，命令返回 `handled` 时也能看到执行错误。命令能否在侧栏完成取决于扩展使用的 UI 方法。用户可从侧栏或 VS Code 命令面板选择「在 Pi 终端中打开」。

**把 RPC 支持的交互映射到侧栏。** `select`、`confirm`、`input` 和 `editor` 通过 `extension_ui_request` 到达，侧栏显示待答提示和对话框，并用同一请求 ID 发送一次 `extension_ui_response` 回答或取消。`notify` 显示为通知，`setStatus` 更新侧栏状态区，文本 `setWidget` 按 Pi 指定的位置显示在输入框上方或下方。状态与文本组件按 Pi 的键更新或清除。`setTitle` 和 `set_editor_text` 更新标题和草稿。Pi 开始读取 RPC 输入后，对话框可以在等待 `prompt` 或会话切换结果期间应答。页面重建从快照恢复有效请求，连接或会话失效时清理待答请求。Pi 保有扩展的原始会话数据，侧栏消息携带渲染需要的内容。

**首次启动有一个 RPC 时序限制。** Pi 1.6.0 在注册 stdin 读取前会等 `session_start` 完成。在该钩子里等待对话框回答会使 RPC 无法就绪，带超时的对话框只能在 Pi 自行返回默认值后继续启动。非阻塞的通知、状态和文本组件可以在启动时送达。连接失败时，侧栏显示启动诊断并提供原生 Pi 终端入口，由终端处理启动钩子的对话框。

**终端交互由原生 Pi 渲染。** Pi 1.6.0 的 `ctx.ui.custom()` 在 RPC 模式返回 `undefined`，终端输入与组件工厂依赖 TUI。自定义组件、渲染器和快捷键在扩展打开的真实 Pi 终端中运行。终端入口与侧栏使用同一套会话和资源配置，无需先建立 RPC 连接。

### 在 Webview 管理第三方扩展

React 管理页显示来源、个人或项目范围、启停配置和应用进度。Webview 提交所选项和动作，`chatBridge` 分派给 `resourceCatalog`，由 `piResources` 执行。`DefaultPackageManager.listConfiguredPackages()` 读取包记录，资源解析列出各包和配置目录的扩展文件，包括只注册工具或钩子的扩展。查看清单时跳过缺失包的安装。`get_commands` 继续为命令选择器提供当前会话的命令。

| 操作 | Pi 中的变更 |
| --- | --- |
| 安装 | 从 npm、Git 或本地包选择来源和范围，由宿主传参执行 `pi install`，项目范围带 `--local`。单个扩展文件可通过文件选择器加入对应范围的 `extensions` 配置。 |
| 卸载 | 用 `pi remove` 移除选定范围的已安装包。移除本地包或通过侧栏添加的单文件引用时保留源文件。手动放在 Pi 的扩展目录中的文件可用启停按钮管理。 |
| 启用、关闭 | 用 Pi `SettingsManager` 保存资源过滤规则。包内扩展按相对路径配置，独立文件使用对应范围的 `extensions` 路径规则。开关保留安装记录和其它资源的配置。项目可继承个人设置，也可在项目范围覆盖单个扩展。 |

项目操作遵守 Pi 的项目信任决定。包变更保存后，侧栏区分「已保存」和「已应用」。宿主在会话空闲时重启受管 RPC，接续已保存的会话，并刷新资源、命令和模型清单。临时会话在下次启动时应用变更，侧栏保留当前上下文。受管终端接管时，侧栏在终端退出后恢复连接并应用配置。

## React 侧栏

编辑器上下文、改动审阅和命令候选参考两款 VS Code 扩展的公开文档。 [Claude Code for VS Code](https://code.claude.com/docs/en/vs-code) · [Codex IDE](https://learn.chatgpt.com/codex/ide) · [Codex IDE 斜杠命令](https://learn.chatgpt.com/docs/ide/slash-commands)

### 布局与输入

| 控件 | 用户路径 |
| --- | --- |
| **Session** | 顶部显示 Pi 返回的会话名或「未命名会话」。宿主通过 Pi 适配器查询当前工作区的历史。选择器可按标题和首条消息筛选，按最近修改时间排序。可新建、恢复或重命名。Pi 确认切换后，同步标题、会话标识和历史。 |
| **Settings** | 顶部入口打开 Webview 内的设置页。用 Pi 提供的列表选择模型与推理档位，也可管理队列、自动压缩、自动重试和第三方扩展。宿主从 `get_state` 和 Pi SDK 读取有效设置，通过 Pi RPC 修改并在收到确认后刷新显示。 |
| **权限选择** | 在输入区显示当前生效的工具权限。可选「只读工具」「改动前确认」「自动执行」，默认「改动前确认」。 |
| **模型、推理档位与上下文用量** | 在输入框旁复用 Settings 的模型和推理档位操作。`get_session_stats.contextUsage` 提供当前上下文占用估算。缺少估算时显示「—」，压缩后在获得新用量时刷新。 |
| **附件 `+`** | 打开菜单选择本地文本文件、图片或当前编辑器选区。编辑器右键「添加到对话」、粘贴和拖入图片也进入同一附件列表。发送前显示可移除的附件，选区引用显示文件与行号，点击后由宿主打开对应位置。 |
| **输入 `@`** | 在光标处开始匹配当前会话工作区的文件和路径。在候选中选中文件后加入同一个附件列表。 |
| **输入 `/`** | 在输入框开头打开命令候选，按名称和描述筛选。选择候选只补全，提交时将 `get_commands` 发现的扩展命令、技能和模板交给 `prompt`。宿主为未占用的名称添加 `/model`、`/compact` 等侧栏操作，经会话接口调用 RPC，并在候选里标明来源。需要原生界面的已知命令提供 Pi 终端入口。 |

聊天记录对 `get_fork_messages` 返回的用户消息提供「在此分支」。调用 `fork` 在所选消息之前分支，Pi 确认后同步会话，把返回的原消息填进输入框供编辑。

Webview 使用宿主签发的附件标识和显示信息。发送时，宿主将文本附件与路径组成上下文，选区保留添加时的行号和文本，图片转为 Pi RPC 的 `images` 字段。文件读取或图片格式检查失败、模型不支持图片时，侧栏提示原因并保留草稿和附件。宿主命令与文件查询带请求标识，只应用当前工作区和输入仍匹配的结果。候选打开时上下键移动、Enter 选择、Esc 关闭，输入法组词期间保留组合输入行为。

### 运行状态与队列

输入区附近显示生成、工具执行、等待回答、自动重试和压缩状态。待答请求优先显示，以便用户找到正在阻塞本轮的操作。工具卡片保留流式输出、失败原因和 Pi 提供的执行时长。

运行时提供「插话」和「完成后发送」，分别调用 `steer` 和 `follow_up`。使用 `queue_update` 的完整队列刷新两类待发文字，提供清空队列和停止全部的入口。清空队列后，侧栏可供用户取回 Pi 返回的待发文字。

### 工具权限

- 「只读工具」允许 Pi 的内置读取、搜索和列表工具，阻止其他工具调用。
- 「改动前确认」允许相同的只读工具。写入、运行命令和其余工具执行前显示工具名与调用参数，等待用户批准或拒绝。
- 「自动执行」沿用 Pi 的工具配置和扩展行为。

宿主用启动参数为受管 Pi 指定权限模式，并通过 `--extension` 装载随包提供的审批扩展。审批扩展在启动时报告生效的模式，在 Pi 的 `tool_call` 事件上执行策略。确认通过 RPC 对话框返回，拒绝时 Pi 阻止该次工具执行。权限选择作用于经 Pi 工具管线发起的模型工具调用和嵌套调用。Pi 项目信任控制项目扩展的装载，扩展代码使用 Pi 进程的系统权限。

切换权限模式时，宿主区分已选择和已应用的模式，在会话空闲时接续同一个持久会话并应用新的启动参数。临时会话保留当前上下文，新模式从下一次启动生效。受管终端使用相同的启动权限，由 Pi 原生界面处理确认。

### 改动审批与审阅

审批卡显示工具、参数和已知的目标文件，提供「允许」和「拒绝」。原生 `edit` 与 `write` 的审批卡增加「查看 Diff」。Pi 原生 `edit` 的 Diff 属于写入后的工具结果。写入前的预览由随包提供的审批扩展在 `tool_call` 阶段根据当前文件计算，再由 Pi 适配器关联到待答请求。侧栏使用请求标识让宿主打开只读 Diff，批准和拒绝仍通过 RPC 对话框应答。

批准绑定本次调用的参数和审阅时的文件内容。实际写入前核对参数与文件内容。任一变化都会使旧批准失效，按新内容生成预览并等待重新确认。

### 页面状态与构建

`useSidebar` 先安装 `message` 监听，再发 `ready`，组件卸载时移除监听。它用 `useReducer` 处理宿主快照和增量。快照替换页面中的历史与会话状态，增量按记录 ID 合并。`TranscriptView` 用记录 ID 作为 React 的 `key`，流式更新同一张工具卡片时保留展开状态。

`useSidebar` 通过 Webview API 读写草稿，按请求 ID 处理提问的接受结果。`ChatApp` 根据宿主给出的操作可用性、草稿和待确认提交来决定控件是否可用。提交成功只清除与本次提交匹配的草稿及附件。

`tsconfig.json` 和 `tsconfig.test.json` 纳入 `.tsx` 文件，使用 `react-jsx`。`scripts/esbuild.mjs` 以 `src/webview/main.tsx` 为浏览器入口，使用自动 JSX 转换，将 React、React DOM 和 Markdown 渲染库一起打包到 `out/chat.js`。审批扩展有单独的构建入口，供 Pi 子进程加载。宿主 HTML 加载随扩展分发的脚本和样式，CSP 限定可加载的资源。

## 接口与状态归属

| 数据 | 唯一写入方 | 对外读取方式 |
| --- | --- | --- |
| 模型上下文、认证、包配置、工具及扩展执行 | Pi 运行时和 Pi SDK 的写入接口 | RPC、Pi SDK、Pi CLI 和原生终端 |
| 持久会话、分支、扩展条目 | 当前持有会话的 Pi 进程 | Pi 会话文件。侧栏使用 `get_state`、`get_entries`、`get_messages` 和 `get_tree` 读取相应视图 |
| 进程、分帧缓冲和请求表 | `PiRpc`，每个连接各自持有 | Pi 适配器调用传输接口 |
| 活跃会话身份、轮次、队列、上下文用量、当前设置、工具权限、待答对话框、扩展展示状态及操作可用性 | `ChatSession` | 快照和变更订阅 |
| 侧栏聊天与工具记录 | 会话的 `transcript` | 根据持久条目和当前连接事件生成的快照及按 ID 更新的记录 |
| 待发送附件及对应内容 | VS Code 扩展宿主 | Webview 获得附件标识、名称、类型及适用的行号，提交时由宿主提供内容 |
| 待审阅的改动预览 | VS Code 扩展宿主 | Webview 用请求标识打开当前待答请求对应的只读 Diff |
| 草稿、选中的附件、待确认的本次提交、滚动位置 | 当前 Webview | `getState()` / `setState()` 保存草稿与有效附件标识，其余为页面局部状态 |

- **Agent 接口以单次连接为单位。** `AgentPort.open` 接收事件监听函数，用组装时提供的工作目录打开连接，返回命令方法和释放方法。命令确认通过返回值交付，流式事件与连接退出通过监听函数交付。接口使用普通数据，Pi RPC 类型由 `host/pi/` 使用。
- **会话公开指令、快照和订阅。** `connect`、`submitPrompt`、`stop`、`newSession`、`chooseModel`、`answerDialog` 发起操作。`getSnapshot` 返回当时的历史和状态，`subscribe` 返回解绑函数。已经交出的快照和记录是只读值，后续增量生成新值。Settings 页读取可用模型列表并提交选中的模型标识，工作台的 Quick Pick 复用相同的会话接口。
- **页面契约使用自己的数据。** `ready`、`prompt`、`stop` 等是用户动作，`snapshot`、`status`、`entry`、`draft` 和 `prompt_result` 是宿主输出。状态携带会话计算的操作可用性，页面再结合草稿内容和本地提交状态启用控件。Pi 请求设置草稿时，桥接层向当前绑定发送一次草稿更新。

## 生命周期与时序

| 路径 | 必须成立的规则 |
| --- | --- |
| 打开或重开侧栏 | 桥接收到 `ready` 后，在同一回调中先发当前快照，再为该绑定订阅一次增量，随后调用 `connect`。解绑会移除订阅。异步指令结果回传给仍有效的原绑定。 |
| 连接 | 有工作目录且尚无连接时启动 Pi，启动前注册事件监听。收到 `get_state` 并同步会话标识、记录和可用命令后开放操作。握手超时或进程提前退出时清理连接和待答请求，保留目标会话。诊断显示最近的 stderr 和启动时遇到的扩展 UI 方法。用户可直接用目标工作目录和已保存的会话打开原生 Pi。缺少受支持工作区时显示原因。 |
| 发送、插话和排队 | 空闲时接受普通提问，生成中可选择插话或排队。空闲和生成中都可用 `prompt` 运行已发现的扩展命令。桥接带请求 ID 返回 Pi 的接收结果，页面只清除与成功提交匹配的草稿及附件。 |
| 流式回复结束 | Pi 适配器将 `agent_settled` 映射为轮次收尾。正常轮次收尾并完成提问接受流程后恢复空闲。`handled` 且无活跃轮次时可在命令确认后直接恢复空闲。 |
| 停止 | 先进入 `stopping` 并取消待答对话框。普通提问的 `abort` 在接受请求结算后发往当前连接，扩展命令的对话框应答与中止走独立通道。「停止全部」先执行 `clear_queue`，再发送 `abort`。 |
| 新建、恢复或切换会话 | 侧栏发起的切换在空闲时串行处理。Pi 确认成功且未取消后，读取活跃身份和历史，并刷新命令目录。扩展命令也可切换会话，通过 `handled` 结算后的 Pi 状态和历史同步侧栏。异步结果以当前连接和会话身份为准。跨目录恢复通过 Pi 的原生选择处理，按目标目录加载对应资源。 |
| 由侧栏切到 Pi 终端 | 会话空闲后记录已保存的会话文件、工作目录和启动选项，等 RPC 进程退出，再以 `--session` 打开同一文件。终端接管期间，侧栏展示接管状态并暂停会话写入。尚未落盘的会话可由用户选择在终端另开会话。交接在当前窗口管理的 RPC 与终端之间串行进行。 |
| 从 Pi 终端回到侧栏 | 等终端里的 Pi 退出，再由用户为交接的会话文件启动 RPC。用 Pi 当前记录重建快照并刷新命令。终端内新建或切换到的其它会话可从会话目录选择恢复。 |
| 断开和关闭 | 进程退出使等待中的 RPC 请求失败。侧栏保留最近快照并显示离线状态，恢复时优先接续已保存的会话。临时会话重新连接后使用新的上下文。窗口管理自己启动的 Pi 进程和终端的释放。 |

工作区范围在 VS Code 接入层检查。选区和文件引用限于 Pi 使用的工作区根目录，清单维持对受信任且非虚拟工作区的支持声明。HTML 由宿主设置 CSP，助手 Markdown 在 Webview 净化，其链接限 HTTP(S)，工具内容使用纯文本。[可靠性清单 R-05/R-06](../verification/reliability-checklist.md)

## 迁移与验收

| 顺序 | 改动 | 可观察结果和验收用例 |
| --- | --- | --- |
| 1. 隔离 Pi 接口并跑通第三方扩展 | 提取 `AgentPort`、Pi 启动和适配模块。将 `PiRpc` 移到适配目录，用真实 Pi 加载测试用的项目扩展与本地包，覆盖命令发现、工具和提供方注册、事件钩子及 RPC UI。 | `RPC-01/02`、`RPC-P01`、`SESSION-01/02` 和 `E2E-01` 通过。信任决定影响项目扩展的发现。连接就绪后，命令可在发出应答前完成对话框交互，执行错误由侧栏展示。首次启动遇到等待回答的钩子时，侧栏在进程退出或连接超时后显示诊断。 |
| 2. 提取会话核心和持久历史 | 以 `ChatSession`、`sessionHistory` 和 `transcript` 接管会话。支持恢复、切换及真实 Pi 终端交接。 | 新建后原会话仍可恢复，扩展取消切换时保留当前快照，扩展发起切换后刷新当前历史。连接失败时可直接打开原生 Pi 完成启动对话框。从侧栏把持久会话交给终端执行 `ctx.ui.custom()`，终端退出后侧栏可恢复同一会话并显示新记录。 |
| 3. 用 React 构建侧栏 | 用 TSX 入口和组件替换 `webview.ts`。增加 Session、Settings、权限选择器、附件菜单和 `@`、`/` 候选。迁移现有操作与扩展管理，交付侧栏扩展交互、工具审批与 Diff、运行状态与队列。 | 干净 VSIX 下通过 `E2E-01/02/03` 和下表的首版路径。 |
| 4. 补齐后续侧栏交互与 Pi 功能覆盖 | 增加编辑器上下文入口、输入区的模型与用量、会话查找和消息分支。逐项实现覆盖表中的侧栏和原生入口，补充 npm 与 Git 包管理、认证、模型、历史、MCP 和设置的验收路径，将依赖检查接入 `npm run check`。 | 通过下表的后续路径。以真实 Pi 验证包管理的个人与项目范围、模型调用第三方工具及自定义提供方，以及原生终端特有交互。升级 Pi 时重复兼容验证。 |

| 阶段 | 侧栏路径 | 可观察结果 |
| --- | --- | --- |
| 首版 | 新建、改名、恢复 Session | 标题、会话 ID 和记录与 Pi 一致，扩展取消切换时保留当前会话。 |
| 首版 | 打开 Settings 并修改模型或推理档位 | 以 Pi 确认为准更新设置页和侧栏状态，重开侧栏仍显示当前值。 |
| 首版 | 选择权限，打开 Diff 并批准或拒绝写入 | 「只读工具」阻止写入。「改动前确认」时验证 `edit` 和 `write` 的 Diff 在写入前可见，拒绝后读到原内容，批准后内容与审阅结果一致。审批期间修改原文件会触发重新确认。原 `E2E-01` 的默认路径增加显式批准步骤。 |
| 首版 | 运行中插话、排队并停止全部 | 侧栏显示工具活动、等待回答、重试及压缩，Pi 的队列事件同步到列表。先清空队列再中止，收到 `agent_settled` 并结算提交后恢复普通提问。 |
| 首版 | 用 `+` 添加图片，输入 `@` 选文本文件 | 输入区显示可移除的附件，实际请求包含选中的文本和图片。移除的附件不会发送，发送失败时保留未发送内容。 |
| 首版 | 补全并执行测试扩展命令 | 键盘选中候选后等提交才执行。侧栏显示通知并可回答对话框。状态和文本组件按各自的标识更新与清除，重开侧栏恢复有效的待答请求和扩展状态。 |
| 首版 | 安装、关闭、启用或卸载扩展包后应用配置 | 安装本地测试包，关闭一个扩展时同包其他资源仍可用，启用后命令恢复，卸载后该范围的包记录消失。恢复同一持久会话，命令和模型清单跟随 Pi 更新。 |
| 随后 | 添加编辑器选区、粘贴或拖入图片 | 右键选区后显示可打开的文件行号引用。粘贴和拖入的图片进入同一附件列表，发送结果与发送前选中的附件相符。 |
| 随后 | 在输入框旁切换模型、调整推理档位并运行 `/compact` | 快捷控件与 Settings 同步。侧栏显示 Pi 的当前用量估算，压缩后暂缺估算时显示「—」，收到新用量时刷新。 |
| 随后 | 检索历史并从可选消息分支 | 可按标题和首条消息筛选，结果按最近修改时间排列。分支后会话标识和记录与 Pi 一致，原消息填入草稿供编辑。 |

先记录现有用例的基线结果。涉及缺陷修复或行为变更时，先用失败用例确定可观察的差异。每批运行 `npm run check`、`npm run lint`、`npm test` 和对应的桌面验证。目录变化同步更新当前架构、语法备忘和可靠性清单中的定位。验证记录包含用例、被测版本、结果和证据路径。 [可靠性清单](../verification/reliability-checklist.md) · [证据记录方式](../../README.md#开发验证)

- **状态属性。** 用 `tests/property/` 的可控连接生成合法的提问确认、队列更新、轮次收尾、停止、断开、重连和终端交接顺序。断言普通提问只能在空闲时提交，`abort` 晚于接受请求结算，停止全部先 `clear_queue` 再 `abort`，旧连接的完成结果对当前快照无影响，同一窗口的 RPC 和终端在交接时串行持有会话。对补全查询和提问确认生成乱序结果，断言旧候选不会覆盖当前输入，成功确认只清理对应的草稿和附件。继续用 `RPC-P01` 验证合法 JSONL 在任意字节切分下恰好交付完整行一次。运行 `npm run test:property`，失败时保留 `seed`、`path` 和最小反例。
- **依赖检查。** 在 `scripts/check-architecture.mjs` 用 TypeScript 模块解析检查导入和再导出，并接入 `npm run check`。按依赖表检查类型导入、运行时导入和循环，报出违规的来源与目标。用 `session → host/pi` 和 `webview → host/vscode` 的反例确认门禁会失败。宿主和页面分别构建为 `out/extension.js` 和 `out/chat.js`。
