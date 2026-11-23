# 第三方 Pi 扩展命令与终端入口 — 任务清单

> 任务行使用 `- [ ] **T###** [P?] 描述 · exact/file/path`。`[P]` 标记可并行任务，同波任务互不依赖且各自使用不同文件。后一波等待前一波完成。
> 新增行为测试先通过现有公开入口取证。先运行确认失败，贴出失败输出。红灯须来自行为断言。已经通过的断言记为基线，保留原断言和用例编号。各项运行输出按任务编号保存在 `test-results/001-pi-extension-rpc/<运行目录>/`，桌面步骤和日志保存在 `test-results/e2e/<运行目录>/`。
> 文件路径从仓库根目录起算。验收按 AC-01～AC-07 判定。 [定稿 spec](spec.md) · [定稿 plan](plan.md)

## Phase 1: Setup

**Wave 1 — 准备基线**

- [x] **T001** 用 `npm ci` 恢复锁定依赖，核对随包 Pi `1.5.2`（实施中随后升级到 `1.6.0`）。记录候选 Git SHA、工作区状态、Node 和编辑器版本，为桌面运行设置 `PI_E2E_EDITOR` 与 `PI_E2E_CLI` · `package-lock.json`

**Wave 2 — 记录原有行为**

- [x] **T002** [P] 用 `npm exec -- vitest run --project integration tests/integration/piRpc.test.ts` 记录 RPC-01/02 的乱序分帧、进程退出和 stderr 基线 · `tests/integration/piRpc.test.ts`
- [x] **T003** [P] 用 `npm exec -- vitest run --project integration tests/integration/agentClient.test.ts` 记录 SESSION-01/02 的轮次收尾、快照恢复和中止顺序基线 · `tests/integration/agentClient.test.ts`
- [x] **T004** [P] 用 `npm run test:e2e -- -t 'E2E-01'` 记录辅助侧栏、选区、实际文件改动、Markdown 和清空草稿的桌面基线，保存 `verification.json` 路径 · `tests/e2e/sidebar.test.ts`

## Phase 2: Foundational（AgentPort 与传输迁移）

### 测试准备

**Wave 3 — 启动测试数据与驱动**

- [x] **T005** [P] 新建 `tests/fixtures/pi-extension-rpc/` 下的启动测试扩展。`session_start` 在 RPC 与 TUI 均等待同一个无超时确认，写入可辨识的诊断和启动记录。记录运行方式、PID、CLI 绝对路径及工作目录，TUI 在启动钩子里检查并记录原 RPC PID 是否已退出。注册一条答复后可执行并显示预设结果的命令 · `tests/fixtures/pi-extension-rpc/startup.ts`
- [x] **T006** [P] 给受控子进程加独立启动场景。临时目录中的测试标记触发 `confirm` 请求和预设 stderr，并扣留 `get_state` 响应。由测试释放退出信号，以便分别观察超时和进程退出 · `tests/fixtures/fake-pi.cjs`
- [x] **T007** [P] 给桌面启动器加启动前准备入口，允许调用方写工作区和独立 Pi 配置，获取固定模型地址，并复用由调用方负责清理的同一临时工作区。保留现有默认启动设置和 VSIX 安装路径 · `tests/e2e/desktop.ts`
- [x] **T008** [P] 将打开侧栏和等待模型就绪分为可单独调用的步骤，保持既有默认流程。补充在集成终端读取可见提示、发送答复和提交命令的工作台操作 · `tests/e2e/workbench.ts`

### Tests

**Wave 4 — 连接清理与终端路径**

- [x] **T009** [P] 用 T006 驱动现有 `AgentClient.start()`，覆盖两条启动失败路径。路径一：等子进程发出提示和 stderr，再控制时钟跨过握手期限，断言诊断含连接超时、`confirm` 类型和预设 stderr。路径二：让子进程提前退出，断言诊断含进程退出而非超时，同样带提示类型和 stderr。两条路径都要断言待答项随连接清空、旧连接的后续事件不改变快照。扣留退出信号时检查释放尚未完成，允许进程退出后检查释放完成。先运行确认失败，贴出失败输出 · `tests/integration/agentClient.test.ts`
- [x] **T010** [P] 新增桌面用例 AC-03，覆盖两条启动失败路径。把 T005 放入受信任临时工作区的 `.pi/extensions/`，在独立 Pi 配置设 `defaultProjectTrust: "always"`。用 T008 打开侧栏并单独等待启动诊断。路径一用保活版 T005，等待上限覆盖 30 秒握手时限，断言连接超时和提示类型可见。路径二用不保活版，断言 Pi 自行退出后侧栏显示进程退出而非超时，同样带提示类型和 stderr。两条路径都点击「在 Pi 终端中打开」，从启动记录检查 TUI 启动钩子运行时旧 RPC 进程已退出、工作目录一致且 TUI 显示同一提示。回答并执行测试命令，核对预设结果，保存两份启动记录和各自 CLI 的 `--version` 输出。先运行确认失败，贴出失败输出 · `tests/e2e/sidebar.test.ts`

**Wave 5 — 属性测试（RPC-P01 分帧）**

- [x] **T011** 用 `npm run test:property -- -t 'RPC-P01'` 记录 300 次生成的迁移前基线。保留原用例名、生成器和断言。输入含多字节字符、Unicode 换行和转义，经 `PassThrough` 覆盖字符中间、LF 前后、单块多帧与末行缺 LF。每块写入后断言生产 `readJsonLines` 恰好按序交付已到 LF 的原记录前缀 · `tests/property/piRpc.test.ts`

**Wave 6 — 属性测试（普通轮次）**

- [x] **T012** 新建普通轮次属性用例。先从现有 `AgentClient` 入口测试，以独立的进程流替身控制 Promise 的结算。生成接受、`agent_end`、重试间隔、`agent_settled` 的合法顺序，插入重发、停止或断开。用 `prompt_result`、快照和调用顺序断言接受和轮次收尾均完成后才可再发，接受结算前没有 `abort`，断开后不向旧连接中止。先运行确认失败，贴出失败输出 · `tests/property/agentClient.test.ts`

**Wave 7 — 属性测试（请求编解码）**

- [x] **T013** 生成 2～6 条合法 RPC 请求和对应响应，覆盖同命令名不同 ID、乱序应答、夹入 UI 事件和 UTF-8 分段。用受控进程流收发生产 `PiRpc`，断言 stdin 逐行解码等于原命令且 ID 唯一，每个 Promise 仅由同 ID 同命令的响应结算一次，事件按序独立交付。先运行确认失败，贴出失败输出 · `tests/property/piRpc.test.ts`

### Implementation

**Wave 8 — 接口、启动参数与启动消息**

- [x] **T014** [P] 声明只用普通数据的 `AgentPort.open(onEvent)` 和单连接接口。定义状态、命令、模型、提问、停止、新会话、对话框应答、事件及可等待退出的释放契约 · `src/session/agentPort.ts`
- [x] **T015** [P] 从扩展安装路径解析随包 `dist/cli.js`，从宿主 PATH 解析 Node。产出共享的程序路径、参数数组、工作目录和 Pi 环境，两种模式沿用 `--no-session`，RPC 增加 `--mode rpc` · `src/host/pi/piLauncher.ts`
- [x] **T016** [P] 在侧栏契约声明启动诊断和打开原生 Pi 终端的用户动作。诊断包含失败类型、近期 stderr 和握手期扩展 UI 方法 · `src/protocol.ts`

T017、T020、T021、T022 按以下波次修改。传输实现只保留 `src/host/pi/piRpc.ts`。RPC 测试直接使用该模块，会话通过 `AgentPort` 连接。

**Wave 9 — RPC 迁移与终端入口**

- [x] **T017** [P] 将生产 `PiRpc` 实现迁入本路径。复用 LF 分帧、ID 与命令名匹配、独立 UI 应答和释放逻辑，支持超时携带 stderr 和等待退出。删除 `src/piRpc.ts` 并切换全部导入方 · `src/host/pi/piRpc.ts`
- [x] **T018** [P] 用 `createTerminal` 接收组装入口给出的 `shellPath`、`shellArgs`、`cwd` 和环境，打开真实 Pi 终端并登记释放。参数逐项传入 VS Code · `src/host/vscode/piTerminal.ts`

**Wave 10 — Pi 适配与 RPC 测试入口切换**

- [x] **T019** [P] 实现 T014 的 Pi 适配。用 T017 发送握手、提问、`get_commands`、中止、新会话和模型命令，保留 `handled`、`started`、`queued`。将会话、工具、扩展 UI、`extension_error` 和进程退出转换成端口事件，并记录握手期间的 UI 方法 · `src/host/pi/piAgent.ts`
- [x] **T020** [P] 将 RPC-01/02 的导入切换到 `src/host/pi/piRpc.ts`，按新启动参数构建受控子进程并等待释放。保留 T002 的判定 · `tests/integration/piRpc.test.ts`
- [x] **T021** [P] 将 RPC-P01 和新编解码属性的生产入口切换到 `src/host/pi/piRpc.ts`。保留生成器及期望值，在迁移批次完成后的 Checkpoint 复跑 T011 与 T013 · `tests/property/piRpc.test.ts`

**Wave 11 — 会话接入**

- [x] **T022** 把 `AgentClient` 的直接 `PiRpc` 导入和构造替换为注入的 `AgentPort`。迁移既有轮次与记录处理，保持 30 秒握手和停止顺序。握手失败时发布诊断、清理待答项，忽略旧连接结果并提供等待失败进程退出的方式 · `src/agentClient.ts`

**Wave 12 — 宿主视图与会话测试切换**

- [x] **T023** [P] 让 `PiChatViewProvider` 接收组装入口提供的端口与终端动作，移除其中的 CLI 路径解析。在侧栏 HTML 添加「在 Pi 终端中打开」按钮，收到动作后等失败连接退出再打开 · `src/chatView.ts`
- [x] **T024** [P] 将会话集成测试的构造入口改为注入真实 Pi 适配，继续用 `tests/fixtures/fake-pi.cjs` 控制子进程。保留 SESSION-01/02 和 T009 的断言 · `tests/integration/agentClient.test.ts`
- [x] **T025** [P] 将 T012 的测试驱动切换为可控的 `AgentPort` 连接和 Promise，保留轮次生成顺序、输入边界及断言 · `tests/property/agentClient.test.ts`

**Wave 13 — 组装与页面动作**

- [x] **T026** [P] 以第一个工作区文件夹组装 `piLauncher`、RPC 端口及终端回调，交给 `PiChatViewProvider`，沿用 VS Code 工作区信任入口和窗口释放流程 · `src/extension.ts`
- [x] **T027** [P] 在现有状态区显示启动诊断，启动失败时显示 T023 的终端按钮并发送 T016 的动作。沿用重连、输入和快照行为 · `src/webview.ts`

**Checkpoint** 复跑 T009、T010、RPC-01/02、SESSION-01/02 和 `npm run test:property`。用实际进程退出和终端输入证据核对 AC-03 的桌面时序。搜索 `src/` 和 `tests/` 中对旧 RPC 模块的导入，确认原文件已删除且引用全部切换。

## Phase 3: 扩展命令与错误（AC-01、AC-02、AC-04、AC-06）

### 测试准备

**Wave 14 — 扩展 fixture 与命令选择驱动**

- [x] **T028** [P] 提供项目测试扩展，注册有确定名称、描述和预设结果的命令。桌面测试将其复制到临时工作区的 `.pi/extensions/`，由 Pi 赋予项目来源 · `tests/fixtures/pi-extension-rpc/project.ts`
- [x] **T029** [P] 新建 `tests/fixtures/pi-extension-rpc/local-package/` 的扩展入口，注册名称和预设结果都与项目命令不同的命令 · `tests/fixtures/pi-extension-rpc/local-package/extension.ts`
- [x] **T030** [P] 提供四条对话框命令，分别触发 `select`、`confirm`、`input`、`editor`。每条在得到预设答复后只发一次对应结果 · `tests/fixtures/pi-extension-rpc/dialogs.ts`
- [x] **T031** [P] 提供必失败的扩展命令，运行时抛出固定错误文本供 `extension_error` 断言使用 · `tests/fixtures/pi-extension-rpc/errors.ts`
- [x] **T032** [P] 为真实 Pi 集成测试提供 Node 管道转发，按进程参数启动随包 CLI，透传 stdin、stdout、stderr 及退出结果，记录送入 Pi 的 `extension_ui_response` 原始帧与 ID · `tests/fixtures/pi-extension-rpc/rpcTap.cjs`
- [x] **T033** [P] 在现有 CDP 工作台驱动添加 Quick Pick 条目读取和选择，分别取 label、description 和来源 detail，供命令与模型选择验收使用 · `tests/e2e/workbench.ts`

### Tests

**Wave 15 — 本地包、通知取证与真实 Pi 应答测试**

- [x] **T034** [P] 声明本地包的 `pi.extensions` 入口指向 T029 的 `./extension.ts`，作为临时 Pi 配置 `packages` 中的本地目录 · `tests/fixtures/pi-extension-rpc/local-package/package.json`
- [x] **T035** [P] 通过工作台 CDP 在提交前开始记录 VS Code 扩展宿主错误通知，在通知中心复核级别、来源和文本。支持读侧栏 `prompt_result.accepted` 作为取证终点 · `tests/e2e/workbench.ts`
- [x] **T036** [P] 通过 T019 的适配和 T032 的管道启动随包 Pi，在独立信任配置中加载 T030。等待每种提示出现，在命令未结算时连续提交两次相同答复。断言原请求 ID 的输入帧恰好一条，结果只出现一次，待答项清空。先运行确认失败，贴出失败输出 · `tests/integration/piExtensionDialogs.test.ts`

**Wave 16 — 属性测试（对话框、断开与错误结算）**

- [ ] **T037** 用可控 `AgentPort` 生成四种合法提示及匹配的答复，插入重复提交、取消、快照重建、断开重连和非待答通知，另生成 `extension_error` 后接 `handled`。断言首次答复在命令结算前即按原 ID 和正确字段发送一次，重复及失效答复均为零，断开清表且旧结果不能改新快照，错误可见后下一次普通提问仍能被接受。先运行确认失败，贴出失败输出 · `tests/property/agentClient.test.ts`

**Wave 17 — 命令发现与信任**

- [ ] **T038** 新增桌面用例 AC-01。在同一 VS Code 受信任的临时工作区加载 T028，分别用干净的 Pi 配置 `defaultProjectTrust: "always"` 与 `"never"` 启动。打开命令选择器，按名称筛出与 T028 声明值一致的条目：信任时恰好一条，其描述和项目来源与声明一致；拒绝信任时该名称的条目数为零。注意 Pi 1.6.0 内置 `llama`、`mcp` 两条 `source: "extension"` 命令，断言只针对 T028 的名称，不要断言选择器总条目数。先运行确认失败，贴出失败输出 · `tests/e2e/sidebar.test.ts`

**Wave 18 — 四种对话框重复提交**

- [ ] **T039** 新增桌面用例 AC-02。在独立 Pi 信任配置中加载 T030。侧栏依次提交四种命令，逐种断言命令未完成时恰好一个待答提示。连续两次尝试提交同一答复后，侧栏仅显示一次预设结果且无待答项。关联 T036 的每个请求 ID 单帧证据。先运行确认失败，贴出失败输出 · `tests/e2e/sidebar.test.ts`

**Wave 19 — 项目扩展与本地包**

- [ ] **T040** 新增桌面用例 AC-04。在干净信任配置中预置 T028 和 T034，从选择器核对项目和包各有恰好一条预设名称及来源匹配的命令。分别选中并提交，两条命令各返回自己的预设结果。关联 T010 中实际 RPC 与终端使用的 CLI 版本证据。先运行确认失败，贴出失败输出 · `tests/e2e/sidebar.test.ts`

**Wave 20 — 错误与下一次提问**

- [ ] **T041** 新增桌面用例 AC-06。在独立 Pi 信任配置中加载 T031，侧栏就绪且空闲时提交必失败命令，断言 `.entry.error` 包含预设文本。提交下一条普通提问，核对接受消息以及本地模型收到该提问。从失败命令提交到下一条提问被接受，用 T035 取证工作台新增未处理异常通知为零，保存通知、错误文本和请求摘要。先运行确认失败，贴出失败输出 · `tests/e2e/sidebar.test.ts`

### Implementation

**Wave 21 — 命令入口与目录读取**

- [ ] **T042** [P] 在消息契约声明打开扩展命令选择器的动作，沿用现有草稿和提问消息 · `src/protocol.ts`
- [ ] **T043** [P] 在空闲连接调用 `listCommands()`，从 `get_commands` 结果筛出 `source` 为 `extension` 的条目，保留名称、描述和来源。选择结果交回发起者时复核连接，处理外部 RPC 拒绝 · `src/agentClient.ts`

**Wave 22 — 命令选择与待答所有权**

- [ ] **T044** [P] 增加侧栏命令按钮的 HTML 和宿主动作，用 Quick Pick 展示 T043 的名称、描述和来源。选择只把 `/名称` 填入当前侧栏草稿，校验发起页面仍有效 · `src/chatView.ts`
- [ ] **T045** [P] 用当前连接和请求 ID 管理待答提示。领取后独立于 `prompt` 结算发送原 ID 的 `value`、`confirmed` 或取消。连接失效清表，接续快照只保留有效请求 · `src/agentClient.ts`

**Wave 23 — 页面点击与命令错误**

- [ ] **T046** [P] 在空闲时启用 T044 的按钮并发送 T042 的动作，沿用现有按 Enter 提问和草稿确认机制 · `src/webview.ts`
- [ ] **T047** [P] 将 Pi 的 `extension_error` 映射到侧栏纯文本错误记录，保留 Pi 文本及来源。`handled` 且无活跃轮次时恢复可提问，独立处理错误事件和 `prompt` 确认 · `src/agentClient.ts`

**Checkpoint** 跑 T036、T037 和 `npm run test:e2e -- -t 'AC-01|AC-02|AC-04|AC-06'`。各用例独立通过，检查 Pi 输入帧记录和工作台通知证据。

## Phase 4: 模型工具与钩子（AC-05）

### 测试准备

**Wave 24 — 注册扩展与固定模型输入**

- [ ] **T048** [P] 提供真实 Pi 测试扩展。用 `pi.registerProvider` 注册 provider `fixture-ext` 和聊天模型 `fixture-tool-model`，注册工具 `fixture_rpc_tool`。提供固定工具结果，`tool_result` 钩子按该工具名发预设 `notify`。provider 指向用例的回环模型地址 · `tests/fixtures/pi-extension-rpc/modelTool.ts`
- [ ] **T049** [P] 在本地 SSE 服务为模型 `fixture-tool-model` 和测试提问 `AC-05 调用扩展工具` 添加分支。首轮返回 `fixture_rpc_tool` 的 `tool_calls`，收到工具结果后回固定正文并记录实际请求。沿用原有修改文件、慢回复和默认分支 · `tests/fixtures/fake-model-server.ts`

### Tests

**Wave 25 — 真实模型路径**

- [ ] **T050** 新增桌面用例 AC-05。在受信任的临时工作区将 T048 放入 `.pi/extensions/`，通过独立 Pi 配置把模型指向 T049 的回环地址并使用测试占位值。先确认 fixture 在真实 Pi 中可用，再从侧栏模型选择控件核对同一条目的 label 为 `fixture-tool-model`、description 为 `fixture-ext`。选中后发送 `AC-05 调用扩展工具`，核对本地模型实际收到该提问、侧栏工具名及预设结果和钩子通知。先运行确认失败，贴出失败输出。已通过的断言纳入基线 · `tests/e2e/sidebar.test.ts`

### Implementation

**Wave 26 — 映射模型和事件**

- [ ] **T051** 按 T050 的红灯定位 Pi 适配，保证 `get_available_models` 与 `set_model` 保留模型 `id` 和 `provider`，工具事件携带调用 ID、工具名与结果，`notify` 携带钩子文本。已满足的映射直接复用 · `src/host/pi/piAgent.ts`

**Wave 27 — 会话展示与模型选择**

- [ ] **T052** [P] 按 T050 的红灯校正会话层的工具记录与通知映射，沿同一调用 ID 更新已有工具卡，钩子通知沿用纯文本通知记录。已满足的映射直接复用 · `src/agentClient.ts`
- [ ] **T053** [P] 按 T050 的红灯核对 Quick Pick 渲染和选择。以 `model.id` 填 label，以 `model.provider` 填 description，提交同一条目的标识。已满足的路径直接复用 · `src/chatView.ts`

**Checkpoint** 执行 `npm run test:e2e -- -t 'AC-05'`。模型条目、侧栏工具记录与钩子通知逐项通过，报告附固定模型请求摘要。

## Final Phase: Polish

**Wave 28 — 更新定位与术语**

- [ ] **T054** [P] 按术语节写明 `AgentPort`、`PiRpc`、JSONL/LF 分帧、`extension_ui_request` 与 `extension_ui_response` 的含义、行为和源码位置。迁移过的路径指到新文件 · `docs/syntax-notes.md`
- [ ] **T055** [P] 更新当前实现的代码地图，写明端口依赖、共享 Pi 启动路径和原生终端入口，并修正旧 RPC 源码链接 · `ARCHITECTURE.md`
- [ ] **T056** [P] 将可靠性清单的 RPC 触发路径切到 `src/host/pi/piRpc.ts`，核对既有用例定位并登记新增属性与桌面用例 · `docs/verification/reliability-checklist.md`
- [ ] **T057** [P] 为完成的 AC-01～06 桌面路径补充用户动作、定位和可观察结果 · `docs/verification/feature-map.md`

在本地和独立干净运行环境分别用 `npm ci` 恢复锁定依赖，对同一个候选版本运行以下门禁。桌面用例使用回环模型和隔离配置，安装包用例均设置 `PI_E2E_VSIX=out/pi-vscode-0.0.1.vsix`。每个 `-t` 选中的用例须有 `passed` 结果，新增跳过数为零。记录命令、AC 或用例 ID、退出码、Git SHA、工作区状态、Pi/Node/编辑器版本和适用的 VSIX SHA-256。 [验证入口](../../../README.md#开发验证)

**Wave 29 — 静态与定向集成回归**

- [ ] **T058** [P] 运行 `npm run lint`、`npm run format:check`、`npm run check`，三个退出码均为 `0` · `package.json`
- [ ] **T059** [P] 用 `npm exec -- vitest run --project integration tests/integration/piRpc.test.ts -t 'RPC-01|RPC-02'` 定向运行两条传输回归，保持原有断言 · `tests/integration/piRpc.test.ts`
- [ ] **T060** [P] 用 `npm exec -- vitest run --project integration tests/integration/agentClient.test.ts -t 'SESSION-01|SESSION-02'` 定向运行两条会话回归，保持原有断言 · `tests/integration/agentClient.test.ts`

**Wave 30 — 属性门禁**

- [ ] **T061** 运行 `npm run test:property`，核对包括 RPC-P01 在内的四组属性均通过，每条从 300 次生成起步。若失败，留存 `seed`、`path`、最小反例及被测版本，以 `FC_SEED`、`FC_PATH` 重放并固定合法最小反例 · `vitest.config.mts`

**Wave 31 — 全套测试与安装包**

- [ ] **T062** [P] 运行 `npm test`，核对类型检查、集成和属性项目均通过，保存完整报告 · `package.json`
- [ ] **T063** [P] 运行 `npm exec --yes --package @vscode/vsce -- vsce package --allow-missing-repository --out out/pi-vscode-0.0.1.vsix`。核对包中有宿主、侧栏和 `@earendil-works/pi-coding-agent/dist/cli.js`，记录包的 SHA-256 并绑定候选版本 · `out/pi-vscode-0.0.1.vsix`

**Wave 32 — 安装包的 RPC 和终端实际启动路径**

- [ ] **T064** 在 PATH 无独立 `pi` 的干净运行环境安装候选 VSIX，运行 `npm run test:e2e -- -t 'AC-03'`。对照 T010 的两份启动记录，核对实际 RPC 和 TUI 使用同一安装目录内 CLI，工作目录一致且各自 `--version` 为 `1.6.0`。同时复验等待进程退出、终端答复及随后命令结果 · `tests/e2e/sidebar.test.ts`

**Wave 33 — 安装包的扩展加载**

- [ ] **T065** 用与 T064 相同的候选 VSIX 和隔离设置运行 `npm run test:e2e -- -t 'AC-04'`。用 T064 的启动记录和本次报告确认项目扩展及本地包是随包 Pi 加载的，各自命令的来源与结果匹配 · `tests/e2e/sidebar.test.ts`

**Wave 34 — 安装包的模型与工具**

- [ ] **T066** 在同一 VSIX 运行 `npm run test:e2e -- -t 'AC-05'`，核对安装环境中注册的模型条目、固定模型请求、预设工具输出和通知，保存与 T064 同版本的安装包报告 · `tests/e2e/sidebar.test.ts`

**Wave 35 — AC-07 桌面基线**

- [ ] **T067** 用同一 VSIX 运行 `npm run test:e2e -- -t 'E2E-01'`。在 `verification.json` 核对用例为 `passed`，对应步骤显示选区送入真实 Pi、文件改变、Markdown 正常和草稿清空 · `tests/e2e/sidebar.test.ts`

**Wave 36 — 停止路径补充回归**

- [ ] **T068** 用同一 VSIX 运行 `npm run test:e2e -- -t 'E2E-02'`，核对停止后本地模型连接被取消且下一轮可以完成 · `tests/e2e/sidebar.test.ts`

**Wave 37 — 重开与重置路径补充回归**

- [ ] **T069** 用同一 VSIX 运行 `npm run test:e2e -- -t 'E2E-03'`，核对重开后草稿与历史恢复，新会话清空历史 · `tests/e2e/sidebar.test.ts`

**Wave 38 — 汇总验证证据**

- [ ] **T070** 汇总两处运行结果及 `verification.json`、`steps.json`、日志和截图的路径，逐项核对 AC-07 的六条用例与候选版本绑定。确认 AC-03 桌面时序和 AC-04/05/07 安装路径证据齐全 · `test-results/001-pi-extension-rpc/verification.md`

**Wave 39 — 最后校验**

- [ ] **T071** 在仓库根目录运行 `bash scripts/check-docs.sh`，要求退出码 `0` 并保存「文档结构校验通过」原文 · `scripts/check-docs.sh`

## AC 覆盖自检

| AC | 覆盖任务 |
| :--- | :--- |
| AC-01 | T019、T028、T033、T038、T042～T044、T046 |
| AC-02 | T019、T030、T032、T036、T037、T039、T045 |
| AC-03 | T005～T010、T015～T019、T022、T023、T026、T027、T064 |
| AC-04 | T010、T015、T019、T026、T028、T029、T033、T034、T040、T042～T044、T046、T064、T065 |
| AC-05 | T033、T048～T053、T066 |
| AC-06 | T019、T031、T035、T037、T041、T047 |
| AC-07 | T001～T004、T011～T013、T017、T020～T022、T024、T025、T058～T070 |
