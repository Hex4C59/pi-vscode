# 会话核心与持久恢复 — 任务清单

> 任务行使用 `- [ ] **T###** [P?] [US#] 描述 · exact/file/path`。`[P]` 标记可并行任务，同波任务互不依赖且各自使用不同文件。后一波等待前一波完成。
> 新增行为先通过当前公开入口或桌面路径确认失败；红灯必须来自行为断言，导入错误、fixture 缺失和环境错误不能作红灯。模块提取等重构用既有回归保证行为不变，记为基础覆盖。实现后第一次运行的模块断言若已通过，按 plan 的约定记为基线覆盖，不替代 E2E 红灯。
> 运行输出按任务编号保存在 `test-results/002-session-core-persistence/<运行目录>/`，桌面步骤和日志保存在 `test-results/e2e/<运行目录>/`。不要改动 001 的证据目录。
> 文件路径从仓库根目录起算。验收按 AC-01～AC-09 判定。 [定稿 spec](spec.md) · [定稿 plan](plan.md)

## Phase 1: Setup

**Wave 1 — 准备基线**

- [ ] **T001** 用 `npm ci` 恢复锁定依赖，记录候选 Git SHA、工作区状态、Node 和编辑器版本；确认随包 Pi 为 `1.6.0`。为桌面运行设置 `PI_E2E_EDITOR=/opt/vscodium-bin/codium`、`PI_E2E_CLI=/usr/bin/codium`、`PI_E2E_OZONE_PLATFORM=headless` · `package-lock.json`

**Wave 2 — 记录原有行为**

- [ ] **T002** [P] 用 `npm exec -- vitest run --project integration tests/integration/piRpc.test.ts` 记录 RPC-01/02 的乱序分帧、进程退出和 stderr 基线 · `tests/integration/piRpc.test.ts`
- [ ] **T003** [P] 用 `npm exec -- vitest run --project integration tests/integration/agentClient.test.ts` 记录 SESSION-01/02 的轮次收尾、快照恢复和中止顺序基线 · `tests/integration/agentClient.test.ts`
- [ ] **T004** [P] 用 `npm run test:property` 记录 RPC-P01 和现有会话属性的通过结果 · `tests/property/agentClient.test.ts`
- [ ] **T005** [P] 用 `npm run test:e2e -- -t 'E2E-01|E2E-02|E2E-03'` 记录选区、停止、侧栏重开和新会话清空的桌面基线 · `tests/e2e/sidebar.test.ts`

## Phase 2: Foundational（端口、历史与提取）

### 测试准备

**Wave 3 — 测试驱动与 fixture**

- [ ] **T006** [P] 给受控子进程补会话场景：`get_state` 返回 `sessionId`、`sessionFile`、`sessionName`；`get_entries` 返回可切换的活跃分支；`switch_session` 可成功或取消；`set_session_name` 写入名称；`new_session` 更新会话身份。保留现有标记文件和事件时序 · `tests/fixtures/fake-pi.cjs`
- [ ] **T007** [P] 新建取消切换的 Pi 项目扩展。只在工作区存在 `cancel-switch` 标记且 `session_before_switch.reason === "resume"` 时返回 `{ cancel: true }`，并记录请求的 target 文件 · `tests/fixtures/session-core/cancelSwitch.ts`
- [ ] **T008** [P] 新建切换会话的 Pi 项目扩展命令。用 `SessionManager.list(ctx.cwd)` 找出与当前文件不同的会话，在命令里调用 `ctx.switchSession(target.path, { withSession })`，切换后的通知放在新上下文 · `tests/fixtures/session-core/switchSession.ts`
- [ ] **T009** [P] 把侧栏桌面用例的 `scenario` 包装抽到独立文件，保留报告目录、步骤记录、截图、失败留证和 `PI_E2E_REPORT_DIR` 行为，供侧栏与会话用例共用 · `tests/e2e/scenario.ts`
- [ ] **T010** [P] 给工作台驱动增加会话读取和操作：读取 `#session` 文本和 `data-session-id`；通过 Pi SDK 核对会话文件；打开会话 Quick Pick；按名称或首条消息选择；读取和填写输入框；执行 `Developer: Reload Window` 后重新附着工作台页面并重新打开侧栏 · `tests/e2e/workbench.ts`
- [ ] **T011** [P] 给桌面驱动返回 `agentDir`，并在截图和失败留证前重新附着当前工作台页面，避免窗口重载后继续使用失效的 CDP session · `tests/e2e/desktop.ts`

**Wave 4 — 共享驱动回归**

- [ ] **T012** 将侧栏用例改为导入 T009 的 `scenario`，删除本地重复实现，复跑 E2E-01/02/03 确认行为不变 · `tests/e2e/sidebar.test.ts`

### Tests

**Wave 5 — 启动参数红灯与最小类型**

- [ ] **T013** [P] 更新 `LAUNCH-01` 并新增 `LAUNCH-02`。仅断言 RPC 默认传 `--continue`，目标文件存在时传 `--session <路径>`，带已确认 ID 但无文件时传 `--session-id <ID>`，记住的文件已不在时回退 `--continue`，RPC 不再出现 `--no-session`；保留原生终端既有断言不变。先运行确认 RPC 旧启动参数导致行为断言失败，贴出实际参数 · `tests/integration/piLauncher.test.ts`
- [ ] **T014** [P] 只声明端口数据与接口：`AgentState` 增加会话字段；新增 `AgentToolCall`、`AgentHistoryMessage`、`AgentHistoryEntry`、`AgentHistory`；`AgentConnection` 增加 `getEntries`、`switchSession`、`setSessionName`。不改变 `AgentPort.open` 签名 · `src/session/agentPort.ts`
- [ ] **T015** [P] 只声明 `SessionTarget`、`SessionSummary`、`SessionHistory`，不导入 Pi SDK 或文件系统 · `src/session/sessionHistory.ts`

### Implementation

**Wave 6 — 启动器与 Pi 适配**

- [ ] **T016** [P] 让 RPC 启动器接收可选 `SessionTarget`。无目标或 `continue` 用 `--continue`；存在文件用 `--session <绝对路径>`；`{ kind: "id", id }` 用 `--session-id <id>`；记住的文件已不在时回退 `--continue`。只移除 RPC 参数中的 `--no-session`，保留原生终端启动路径不变 · `src/host/pi/piLauncher.ts`
- [ ] **T017** [P] 在 `get_state` 中保留 `sessionId`、`sessionFile`、`sessionName`；实现 `getEntries`、`switchSession`、`setSessionName`。将 `SessionEntry` 映射成普通历史数据，用户/助手/工具结果之外的条目标记为 `other`，图片显示为 `[图片]` · `src/host/pi/piAgent.ts`
- [ ] **T018** [P] 用 Pi SDK 实现会话目录查询：按 `PI_CODING_AGENT_SESSION_DIR` → `SettingsManager.getSessionDir()` 解析目录，相对路径按 `cwd` 解析；用 `SessionManager.list(cwd, sessionDir)` 映射 `SessionSummary` · `src/host/pi/piSessionHistory.ts`
- [ ] **T019** [P] 实现 `Transcript`：活跃分支回溯、用户/助手/工具折叠、调用 ID 配对、12,000 字符预览、不可变快照和实时增量接口 · `src/session/transcript.ts`

**Wave 7 — 会话核心提取**

- [ ] **T020** 从 `AgentClient` 提取 `ChatSession` 的连接、恢复、轮次、待答对话框、模型和命令处理；新建会话先保留原有清空当前记录的语义。连接成功后用 `getState` + `getEntries` 重建快照；按 `getState` 记目标：有 `sessionFile` 记 `file`，只有 `sessionId` 记 `id`。记住的 `file` 与实际 `sessionFile` 不一致时追加一条说明原会话不可用的通知。保留 SESSION-01/02 的停止和提交时序；暂不实现侧栏会话选择、改名和 Pi 扩展切换刷新 · `src/session/chatSession.ts`

**Wave 8 — 会话核心回归**

- [ ] **T021** [P] 新增 `HISTORY-01`。用临时会话目录和真实 `SessionManager` 造出多条会话，断言名称、首条消息、ID、修改时间、最近修改排序和 cwd 过滤；实现后第一次通过则记基线覆盖 · `tests/integration/piSessionHistory.test.ts`
- [ ] **T022** [P] 新增 `TRANSCRIPT-01`。用带分支、工具调用、工具结果、未知角色和超长输出的条目验证只取活跃分支、按调用 ID 配对、悬空工具标记、12,000 字符截断和快照副本 · `tests/integration/transcript.test.ts`
- [ ] **T023** [P] 新增 `TRANSCRIPT-P01`。用 `fast-check` 生成树、活跃叶子和消息条目，断言分支过滤、工具配对、未知条目跳过、截断和不可变性。每条从 300 次生成起步 · `tests/property/transcript.test.ts`
- [ ] **T024** [P] 将 SESSION-01/02 迁移到 `ChatSession`，保留原断言与用例名；新增 `SESSION-03` 验证 `getState` + `getEntries` 恢复会话身份、模型和历史，旧连接的迟到结果不能改写新快照 · `tests/integration/chatSession.test.ts`
- [ ] **T025** [P] 将现有会话属性测试迁移到 `ChatSession`，保留轮次顺序、停止和断言的生成器。删除旧的 `tests/property/agentClient.test.ts` · `tests/property/chatSession.test.ts`

**Checkpoint A** 跑 T013、T021～T025 和既有 RPC-01/02。`LAUNCH-01/02` 为绿，SESSION-01/02/03 与属性通过；旧 `AgentClient` 仍可由桌面用例使用，尚无会话选择入口。

## Phase 3: 持久恢复（US-01，P1）

### Tests

**Wave 9 — 窗口重载红灯**

- [ ] **T026** 新增 `E2E-04` 与 `E2E-11`。`E2E-04`：发送一轮提问并记录标题、`data-session-id`、历史文本、Pi `sessionFile` 和会话文件数；运行 `Developer: Reload Window` 后重新打开侧栏，断言恢复同一条会话、Pi 文件路径和历史一致、文件数不变；同一用例补一段：新建会话后不发消息就重载，断言会话 ID 不变、历史为空、下一条提问写入该会话自己的文件。`E2E-11`：记下 `sessionFile` 后删除该文件，重载并打开侧栏，断言显示原会话不可用的说明、侧栏会话 ID 与 Pi `get_state` 一致、无未处理异常。先运行确认旧侧栏缺少会话标识或重载后历史为空，贴出失败步骤 · `tests/e2e/session.test.ts`

### Implementation

**Wave 10 — 页面契约与组装**

- [ ] **T027** [P] 在页面契约增加 `session?: { id; name? }`，保留现有 `snapshot`、`status`、`entry`、`draft`、`prompt_result` 结构；会话动作留到后续波次，不向 Webview 发送会话文件路径 · `src/protocol.ts`
- [ ] **T028** [P] 在组装入口读取 `workspaceState` 的 `pi.session.<folder.uri>`，构造初始 `SessionTarget`；提供 RPC `openPort(target)` 和 `remember(target)`。没有工作区时不创建 RPC 端口，会话保持离线；原生终端回调保持现状 · `src/extension.ts`
- [ ] **T029** [P] 让 `PiChatViewProvider` 接收 `ChatSession`，在页面 `ready` 前订阅 `SessionUpdate`，把快照、状态、条目、草稿和提交结果映射为页面消息；卸载页面时解除订阅，不释放会话 · `src/chatView.ts`
- [ ] **T030** [P] 在侧栏头部增加会话标题按钮和 `data-session-id`；显示名称或「未命名会话」，无会话时禁用。保留工作区、新建和现有控件，不向 Webview 暴露会话文件路径 · `src/webview.ts`
- [ ] **T031** [P] 调整工具栏样式，让会话标题、工作区、改名和新建按钮在窄侧栏内不重叠并保持省略显示 · `media/chat.css`

**Wave 11 — 删除旧入口**

- [ ] **T032** 删除 `AgentClient`，搜索 `src/`、`tests/` 确认所有导入已切到 `ChatSession`；保留 `protocol.ts` 作为页面契约 · `src/agentClient.ts`

**Checkpoint B** 跑 `E2E-04` 和 E2E-01/02/03。侧栏显示与 Pi 一致的标题和会话标识，窗口重载后历史与 ID 不变，Pi `sessionFile` 仍指向原文件；E2E-03 的新会话仍清空当前历史。

## Phase 4: 新建、恢复与切换（US-02，P1）

### Tests

**Wave 12 — 新建后恢复旧会话红灯**

- [ ] **T033** 新增 `E2E-05`：在会话 A 发一条消息后点击「＋ 新会话」，断言 Pi 的 ID/文件变化、侧栏历史清空；打开会话选择器，A 仍以名称或首条消息出现；选择 A 后 Pi 的 ID/文件和侧栏历史恢复，下一条提问写入 A 文件。先运行确认没有会话选择入口，贴出失败步骤 · `tests/e2e/session.test.ts`

**Wave 13 — 切换与写入目标红灯**

- [ ] **T034** 新增 `E2E-06`：准备 A、B 两条不同历史，从 B 切换到 A，断言侧栏标题、ID 和历史只属于 A，并从 Pi `get_state.sessionFile` 确认当前文件为 A；切换完成后发送提问，A 文件更新且 B 不改。切换期间再次触发切换或发送应被忽略。先运行确认失败，贴出失败步骤 · `tests/e2e/session.test.ts`

### Implementation

**Wave 14 — 会话选择与切换**

- [ ] **T035** 在 `ChatSession` 改造 `newSession` 并增加 `pickSession` 和 `switchTo`：空闲时进入 `working`，用 `SessionHistory.list()` 取候选，Pi 确认后重读身份和历史并 `remember`。`cancelled` 时保留快照；连接变化时丢弃结果；同一会话不重复切换 · `src/session/chatSession.ts`
- [ ] **T036** 在 `chatView` 里用 Quick Pick 展示会话。label 为名称或首条消息，description 为另一项，detail 为 ID 和修改时间，`matchOnDescription: true`；空列表显示提示并返回取消 · `src/chatView.ts`
- [ ] **T037** 让头部会话按钮在空闲时发送 `pick_session`，在 working、running、starting、offline 时禁用 · `src/webview.ts`
- [ ] **T038** 在页面契约增加 `pick_session` 动作，保持现有动作和新会话动作不变 · `src/protocol.ts`

**Wave 15 — 切换回归**

- [ ] **T039** 新增 `SESSION-04`：用可控端口验证新建后旧会话可恢复、切换后身份和历史替换、切换串行、重复请求被忽略、旧连接结果不写新快照、下一次提问只发往当前连接 · `tests/integration/chatSession.test.ts`
- [ ] **T040** 扩展 `SESSION-P01`：生成空闲/运行中选择、取消、切换成功、切换被取消、断开和重连的顺序，断言只有一个切换在途，`cancelled` 保持身份和历史，重连使用最后确认的目标。每条从 300 次生成起步 · `tests/property/chatSession.test.ts`

**Checkpoint C** 跑 `E2E-05`、`E2E-06`、`SESSION-04` 和 `SESSION-P01`。旧会话可从选择器恢复，切换后的记录和写入目标与 Pi 一致。

## Phase 5: 取消、改名与扩展切换（US-03，P1）

### Tests

**Wave 16 — 取消切换红灯**

- [ ] **T041** 新增 `E2E-07`：加载取消恢复的测试扩展，在 A、B 两条会话中把标记文件放到工作区，从 B 尝试切到 A。断言侧栏标题、ID 和历史仍为 B，Pi `get_state.sessionFile` 仍指向 B，工作台新增的未处理异常通知为 0，下一条提问写入 B。先运行确认失败，贴出失败步骤 · `tests/e2e/session.test.ts`

**Wave 17 — 改名红灯**

- [ ] **T042** 新增 `E2E-08`：点击「改名」，输入唯一名称并提交；断言标题、选择器 label 和 Pi 会话文件中的 `session_info` 一致，`sessionId` 与 `sessionFile` 不变。取消输入和空名称不改变任何状态。先运行确认没有改名入口，贴出失败步骤 · `tests/e2e/session.test.ts`

**Wave 18 — 扩展命令切换红灯**

- [ ] **T043** 新增 `E2E-09`：加载注册切换命令的项目扩展，在 B 中运行命令切到 A。断言命令结算后侧栏 ID 和历史变为 A，Pi `get_state.sessionFile` 指向 A，下一条提问写入 A。先运行确认侧栏仍停留在 B，贴出失败步骤 · `tests/e2e/session.test.ts`

### Implementation

**Wave 19 — 取消、改名与命令后刷新**

- [ ] **T044** 在 `ChatSession` 处理 Pi 的 `switch_session` 取消：不更新身份和历史，只恢复空闲；实现 `renameSession`，空白和取消不发 RPC，成功后重读 `getState`；命令返回 `handled` 且无活跃轮次时比较 `sessionId`，变化时读 `getEntries` 并替换快照，名称变化只更新标题 · `src/session/chatSession.ts`
- [ ] **T045** 在 `chatView` 增加改名输入框，回填当前名称，空值校验；取消返回 undefined，不触发会话操作 · `src/chatView.ts`
- [ ] **T046** 在头部增加改名按钮，空闲且有会话时启用，点击发送 `rename_session` · `src/webview.ts`
- [ ] **T047** 在页面契约增加 `rename_session` 动作 · `src/protocol.ts`

**Wave 20 — 会话边界回归**

- [ ] **T048** 新增 `SESSION-05`、`SESSION-06`：受控连接验证取消切换保留身份和历史；`handled` 后 `sessionId` 变化时替换历史，只有名称变化时只更新标题；`started`、`queued` 不触发命令后刷新 · `tests/integration/chatSession.test.ts`
- [ ] **T049** 扩展 `SESSION-P01` 覆盖取消、改名、命令后刷新和旧连接迟到结果；生成 `handled`、`started`、`queued` 的合法顺序。每条从 300 次生成起步 · `tests/property/chatSession.test.ts`

**Checkpoint D** 跑 `E2E-07`、`E2E-08`、`E2E-09`、`SESSION-05`、`SESSION-06` 和扩展后的 `SESSION-P01`。取消切换保留 B，改名同步三处，Pi 扩展命令切换后侧栏跟随 A。

## Final Phase: Polish

**Wave 21 — 文档定位**

- [ ] **T050** [P] 按术语节写明 `SessionManager.list`、`--continue`/`--session`/`--session-id`、`session_before_switch`、`workspaceState` 和活跃分支回溯的含义、行为与源码位置；同时改掉三处引用已删 `AgentClient` 的小节：「try / catch（`src/agentClient.ts` 中的 `start()`）」「侧栏的端口注入（`src/chatView.ts`）」「构造调用里的几种写法」，把例子换到 `ChatSession` 与 `chatView` 的新入口 · `docs/syntax-notes.md`
- [ ] **T051** [P] 更新当前代码地图和状态归属：删除 `AgentClient`，写明 `ChatSession`、`Transcript`、`SessionHistory`、`piSessionHistory` 和持久会话目标；修正 `--no-session` 的过时说明 · `ARCHITECTURE.md`
- [ ] **T052** [P] 更新可靠性清单的 R-04，并新增会话恢复/切换条目，写明触发文件、用例 ID 和预期；把会话用例定位补到用例列表 · `docs/verification/reliability-checklist.md`
- [ ] **T053** [P] 在功能地图补充会话标题、标识、新建、改名、恢复/切换、窗口重载和取消切换的用户动作、定位与可观察结果 · `docs/verification/feature-map.md`

**Wave 22 — 静态与定向回归**

- [ ] **T054** [P] 运行 `npm run lint`、`npm run format:check`、`npm run check`，三个退出码均为 `0` · `package.json`
- [ ] **T055** [P] 定向运行 `LAUNCH-01/02`、`HISTORY-01`、`TRANSCRIPT-01`、`SESSION-01`～`SESSION-06`，核对无新增跳过 · `tests/integration/chatSession.test.ts`
- [ ] **T056** [P] 运行 `npm run test:property`，核对 `RPC-P01`、`TRANSCRIPT-P01`、`SESSION-P01` 均通过，每条从 300 次生成起步。失败时保留 `seed`、`path`、最小反例和被测版本 · `tests/property/chatSession.test.ts`
- [ ] **T057** [P] 运行 `npm test`，核对类型检查、集成和属性项目全部通过，保存完整报告 · `package.json`

**Wave 23 — 桌面与安装包**

- [ ] **T058** 用 `npm exec --yes --package @vscode/vsce -- vsce package --allow-missing-repository --out out/pi-vscode-0.0.1.vsix` 打包，记录 SHA-256，并确认包内含宿主、侧栏和随包 Pi CLI · `out/pi-vscode-0.0.1.vsix`
- [ ] **T059** 在 PATH 去掉 `~/.pi/agent/bin` 的干净环境安装 T058 的 VSIX，设置 `PI_E2E_VSIX` 后运行 `E2E-04`、`E2E-07`、`E2E-08`、`E2E-11`。核对恢复、空会话身份、取消、改名、文件缺失说明和会话文件证据，记录 Pi/Node/编辑器版本 · `tests/e2e/session.test.ts`
- [ ] **T060** 在开发树或同一 VSIX 环境运行 `npm run test:e2e -- -t 'E2E-01|E2E-02|E2E-03|E2E-04|E2E-05|E2E-06|E2E-07|E2E-08|E2E-09|E2E-11'`。每条选中用例须为 `passed`，新增跳过数为零；失败附 `desktop.log` 和截图 · `tests/e2e/session.test.ts`
- [ ] **T061** 汇总红灯、绿灯、属性反例和桌面报告，逐项绑定 AC-01～AC-09、Git SHA、工作区状态、Pi/Node/编辑器版本和 VSIX SHA-256。确认 001 证据目录未改动 · `test-results/002-session-core-persistence/verification.md`

**Wave 24 — 最后校验**

- [ ] **T062** 在仓库根目录运行 `bash scripts/check-docs.sh`，要求退出码 `0` 并保存「文档结构校验通过」原文 · `scripts/check-docs.sh`

## AC 覆盖自检

| AC | 覆盖任务 |
| :--- | :--- |
| AC-01 | T001、T013、T016～T020、T021、T024、T026～T032、T055、T059、T060 |
| AC-02 | T018、T024、T025、T033、T035～T040、T060 |
| AC-03 | T017、T018、T020、T022～T025、T034～T040、T060 |
| AC-04 | T007、T041、T044、T048、T049、T060 |
| AC-05 | T042、T044～T049、T059、T060 |
| AC-06 | T008、T043、T044、T048、T049、T060 |
| AC-07 | T013、T016、T020、T026、T055、T059、T060 |
| AC-08 | T020、T026、T059、T060 |
| AC-09 | T001～T005、T012、T021～T025、T032、T054～T062 |
