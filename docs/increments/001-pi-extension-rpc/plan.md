# 第三方 Pi 扩展命令与终端入口 — 技术方案

## Technical Context

| 来源 | 已核对的事实与本次用法 |
| --- | --- |
| 既有代码 | 扩展宿主使用 TypeScript、Node.js 和 VS Code API，侧栏使用现有 DOM 和 Quick Pick。构建入口仍生成 `out/extension.js` 与 `out/chat.js`。运行环境为 VS Code 1.106+ 和 Node.js 22.19+。 [扩展清单](../../../package.json) · [构建](../../../scripts/esbuild.mjs) · [运行环境](../../../README.md#安装与启动) |
| 既有代码 | `package-lock.json` 锁定 Pi `1.6.0`。`PiRpc` 已实现流式 UTF-8 解码、LF 分帧、请求匹配和退出诊断。`AgentClient` 已维护轮次和对话框，`chatView.ts` 的模型选择器直接显示模型 ID 和 provider。 [锁文件](../../../package-lock.json) · [PiRpc](../../../src/host/pi/piRpc.ts) · [AgentClient](../../../src/agentClient.ts) · [模型选择](../../../src/chatView.ts#L118) |
| 既有代码 | 已有 Vitest、fast-check、基于 Node HTTP 的固定 SSE 模型和桌面 CDP 驱动。语法备忘已有绝对 CLI 路径、JSONL 解码和 `FC_SEED`/`FC_PATH` 的说明。 [测试配置](../../../vitest.config.mts) · [本地模型](../../../tests/fixtures/fake-model-server.ts) · [桌面环境](../../../tests/e2e/desktop.ts) · [语法备忘](../../syntax-notes.md) |
| 约束文件 | `spec.md` 的 AC-01～AC-07 是唯一需求源。目标架构提供第 1 步的分层、启动限制和时序依据。`AgentPort` 的定义取自目标架构，`extension_ui_request` 的字段与应答规则取自随包的 `docs/rpc-extension-ui.md`。命令、信任与模型注册另核对了随包的 `rpc-commands.md`、`security.md` 和 `custom-provider.md`。 [定稿 spec](spec.md) · [目标接口](../../architecture/target.md#接口与状态归属) · [验证约束](../../../AGENTS.md#开发验证) |
| 本次新增 | 增加连接接口、Pi 启动与适配模块、侧栏命令选择和启动失败后的终端入口，以及对应测试。无新增依赖。已在清单与锁文件核对 Pi、Vitest 和 fast-check，在宿主与测试中确认 Quick Pick、Node 子进程、HTTP SSE 和 CDP 已有调用，终端使用现有 VS Code API。

**依赖版本**：001 实施中把随包 Pi 从 `1.5.2` 升到 `1.6.0`。升级前的 Wave 1～15 证据仍按 `1.5.2` 记录；AC-04、AC-07 和剩余任务按 `1.6.0` 断言。1.6.0 的破坏性变更只涉及扩展组件 `render()` 的返回值，本仓库未使用组件渲染；RPC 的 `extension_error` 字段与启动时序不变。 [扩展清单](../../../package.json) · [锁文件](../../../package-lock.json) · [现有工作台驱动](../../../tests/e2e/workbench.ts) |

## Constitution Check

- 外部调用失败时保留具体诊断。新增文件写中文用途说明，类和公开方法写一行 JSDoc，注释解释取舍，接口术语记到语法备忘。实现时一次迁移 `PiRpc` 和全部导入方，清理原路径，核对构建和测试定位。 [编码规范](../../../AGENTS.md#编码规范)
- 沿用 Prettier、camelCase、纯类型 `import type` 和显式 `void`。`session/agentPort.ts` 只声明普通数据，Pi 类型归 `host/pi/`，Pi 与 VS Code 两端由 `extension.ts` 组装。001 沿用 `AgentClient` 到侧栏的公开路径，完整会话与资源分层在后续增量交付。 [格式与命名](../../../AGENTS.md#格式与命名) · [依赖方向](../../architecture/target.md#依赖方向)
- 先确定用户动作和可观察结果，再确认失败、最小实现、回归并留证。编解码、分帧、时序均有属性用例。按模板保存本方案并运行 `bash scripts/check-docs.sh`，架构变更同步导出可编辑源图与 PNG。 [开发验证](../../../AGENTS.md#开发验证) · [文档结构约定](../../../AGENTS.md#文档结构约定) · [可靠性清单](../../verification/reliability-checklist.md)

## Architecture & Module Breakdown

在现有会话与 Pi 子进程之间提取 `AgentPort`，沿用 `AgentClient` 的轮次、对话框和侧栏消息。`extension.ts` 组装同一随包 CLI 的 RPC 与原生终端入口，Pi 继续处理扩展加载、项目信任和执行。侧栏复用 Quick Pick、工具记录、提示交互和错误条目。 [目标图](../../architecture/target.png) · [可编辑源图](../../architecture/target.drawio)

| 模块 | 职责与复用 | 对应 AC |
| --- | --- | --- |
| `src/session/agentPort.ts`、`src/agentClient.ts` | 为单次连接提供类型化操作和事件。`AgentClient` 改为接收该接口，复用 `start`、`prompt`、`stop`、模型选择、工具记录和对话框表。 | AC-01～07 |
| `src/host/pi/piLauncher.ts`、`src/extension.ts` | 从扩展安装路径解析绝对 CLI 路径，从宿主 PATH 解析 Node，按工作区和运行方式生成独立的程序、参数、目录和环境。两种方式沿用临时会话，RPC 追加 `--mode rpc`。组装入口把 Pi 接口和打开终端的动作交给侧栏。 | AC-01、AC-03、AC-04、AC-07 |
| `src/host/pi/piAgent.ts`、`src/host/pi/piRpc.ts` | `piAgent` 映射 Pi 命令和事件。将现有 `PiRpc` 迁入同目录，复用 `readJsonLines`、请求 ID 与命令名核对、stderr 缓冲和进程释放。握手超时保留近期 stderr。 | AC-01～07 |
| `src/chatView.ts`、`src/protocol.ts`、`src/webview.ts`、`src/host/vscode/piTerminal.ts` | 用现有页面绑定与模型、记录、对话框控件。增加命令 Quick Pick 和启动诊断中的可点击终端入口，复用草稿和提交消息。终端用 `createTerminal` 的 `shellPath`、`shellArgs`、`cwd` 和继承自宿主的 Pi 环境参数启动。 | AC-01～07 |

1. **命令发现与执行（AC-01、AC-02、AC-04、AC-06）**。空闲时打开选择器，在当前连接查 `get_commands` 并展示 `source` 为 `extension` 的条目。名称、描述与来源取自 Pi。选择条目后把 `/名称` 填入草稿，沿用提问提交。结果仅回到发起查询的有效页面和连接。Pi 的信任决定随配置生效，VS Code 的工作区信任控制入口可用性。
2. **连接与对话框（AC-02、AC-03、AC-07）**。注册监听后发 `get_state`，沿用 30 秒握手时限。就绪后，回答、取消和停止清理从当前待答表领取提示，答复独立写入 stdin。握手期间记录扩展 UI 方法。若启动钩子等答复而阻塞 stdin 注册，有两条失败路径：扩展自保活时进程存活到握手超时，诊断显示超时；扩展不保活时 Pi 发出提示后自行退出（实测退出码 0），诊断显示进程退出。两条路径都清除连接和待答项，并带上已收到的提示类型及 stderr。点击后等待失败的 RPC 子进程退出，以原工作目录和同一 Pi 配置启动原生终端。
3. **模型与错误（AC-05、AC-06）**。本地模型通过正常提问触发工具。工具事件更新现有工具卡，钩子的 `notify` 进入通知记录。`extension_error` 经适配进入侧栏错误记录，命令收尾和错误展示分别处理。`handled` 且无活跃轮次时恢复普通提问，正常轮次沿用 `agent_settled` 和提问确认。

完整依赖门禁、持久会话交接、React 侧栏和包管理的 001 实施归类为「超出 spec 范围，需确认」。 [定稿范围](spec.md#scope) · [迁移与验收](../../architecture/target.md#迁移与验收)

## Data Model（如适用）

| 数据 | 归属与约束 | 对应 AC |
| --- | --- | --- |
| 启动参数与诊断 | `PiLaunch` 包含 Node 路径、参数数组、工作目录和继承的环境。诊断记录失败类型、最近 stderr 和握手期见到的 UI 方法。失效连接的结果随连接丢弃。 | AC-03、AC-04 |
| 命令和模型条目 | 命令包含 `name`、可选 `description`、Pi `source` 及来源元数据。模型选择只需 `id` 和 `provider`，两者共同标识模型。选择结果用当前连接校验。 | AC-01、AC-04、AC-05 |
| 待答对话框 | 会话持有连接身份、Pi 请求 ID、方法和展示字段。页面持有标识当前待答项的 ID。提交时先取出待答项，再向原连接发送，以便重复提交和重开页面时保持一次应答。`notify` 不进入待答表，断开时清表。 | AC-02、AC-03 |
| 执行错误和轮次 | 错误事件携带 Pi 的 `error`、来源和事件名。侧栏按现有纯文本错误条目渲染。命令确认、正常轮次收尾和协议错误保留各自含义。 | AC-06、AC-07 |

## API / Interface Contracts（如适用）

| 边界 | 接口与结果 | 对应 AC |
| --- | --- | --- |
| `AgentPort` | `open(onEvent): AgentConnection` 以组装的工作目录和参数开启单次连接。连接提供 `getState()`、`listCommands()`、`submitPrompt(text)`、`stop()`、`newSession()`、模型查询与选择、`answerDialog(id, value)`、`dispose()`。命令结果以 Promise 返回，事件和连接关闭走监听。关闭清理可等待子进程退出。 | AC-01～07 |
| Pi 适配 | `submitPrompt` 返回 `handled`、`started` 或 `queued` 的接受结果。`PiRpc.request` 用 ID 查等待项并核对命令名，外部请求失败、超时或进程退出时结算等待项。`extension_error` 是独立事件，包括返回 `handled` 的错误路径。 | AC-02、AC-03、AC-06、AC-07 |
| 对话框应答 | `select`、`input`、`editor` 发送 `value`，`confirm` 发送 `confirmed`，取消发送 `cancelled: true`。`extension_ui_response` 使用 Pi 原请求 ID，不等待普通 RPC 响应，命令仍等待答复时即可发送。 | AC-02 |
| 页面入口 | 在现有消息契约增加打开扩展命令选择器、打开原生 Pi 的动作和启动诊断。模型选择沿用 Quick Pick 的 `label = model.id`、`description = model.provider`。终端以参数数组启动。 | AC-01、AC-03～05 |

## Key Technical Decisions

1. **决策** 提取 `AgentPort` 和 Pi 适配，迁移现有传输，沿用侧栏和会话状态。对应 AC-02～07。
   - **理由** 将 Pi 字段转换集中在宿主适配，保持既有分帧和会话行为的可测性。
   - **放弃的替代方案及原因** 换用 Pi SDK RPC 客户端会替换现有回归覆盖的请求、退出和 UI 应答路径。同期重写会话核心会扩大迁移范围。
2. **决策** 用真实 Pi 发现并运行扩展命令，对话框由独立应答路径解阻。对应 AC-01、AC-02、AC-04。
   - **理由** Pi 掌握项目信任、已注册的命令和来源。命令可以在返回 `handled` 前等待侧栏答复。
   - **放弃的替代方案及原因** 宿主扫描扩展目录会重复 Pi 的信任与包加载逻辑。把应答排在原命令之后会使等待用户输入的命令无法完成。
3. **决策** 共享启动参数来源，启动失败后提供原生终端。对应 AC-03、AC-04。
   - **理由** Pi 1.6.0 在 `session_start` 完成后才开始读取 RPC stdin。VS Code 集成终端可以在同一目录用原生界面回答。
   - **放弃的替代方案及原因** 在启动阶段提前写入答复，Pi 仍无法读取。调用 PATH 上的 `pi` 可能打开另一版本。
4. **决策** 由测试扩展注册一个测试 provider 和至少一个模型，选择该模型发送真实提问，用本地 SSE 返回扩展工具调用。对应 AC-05。
   - **理由** 命令处理器的 `ExtensionCommandContext` 没有 `ctx.executeTool()`。模型调用经过 Pi 的工具与钩子路径，提供方可从模型条目验收。
   - **放弃的替代方案及原因** 命令直接调用工具绕开模型工具链且缺少所需上下文。仅配置 `models.json` 会漏验扩展注册。
5. **决策** 将 Pi 执行错误写入侧栏，从 VS Code 工作台的扩展宿主错误通知取证「未处理异常提示」为零。对应 AC-06。
   - **理由** Pi 命令失败可能仍返回 `handled`。工作台通知与侧栏的预期错误采用不同观察点。
   - **放弃的替代方案及原因** 只判断 `prompt` 成败会漏掉 `extension_error`。以侧栏正文判断未处理异常会把预期错误当作宿主异常。
6. **决策** 保留现有回归用例与断言，增加真实 Pi 场景和缺失的属性。对应 AC-01～07。
   - **理由** 固定输入适合复现验收路径，生成输入覆盖难以枚举的字节切点与事件顺序。
   - **放弃的替代方案及原因** 仅跑桌面冒烟难以定位时序反例。仅用假 Pi 无法验证真实的信任、提供方注册和启动钩子。

## Risks & Open Items

### TDD 与 AC 验收

每阶段先写断言及所需 fixture，再走旧实现的公开入口，先运行确认失败并记录原因。导入或环境失败不能作红灯。若断言已通过，记为基线覆盖，新增路径用尚未具备的可观察结果确认红灯。随后做最小实现，重跑同一用例及对应回归。 [TDD](../../../.agents/skills/tdd/SKILL.md) · [可靠性清单](../../verification/reliability-checklist.md)

| 阶段 | 先运行确认失败 | 通过后要留的证据 |
| --- | --- | --- |
| 传输迁移与启动（AC-03、AC-04、AC-07） | 先记录原回归基线。有等待回答的启动钩子时，旧侧栏缺少提示类型和可点击的原生终端入口，先运行确认失败，再移动传输与复用启动路径。 | 用临时 Pi 配置运行真实 Pi。两条启动失败路径各跑一次：保活版等到握手超时，不保活版等 Pi 自行退出。两者都要核对诊断内容含提示类型和 stderr。由侧栏入口打开终端、回答并执行测试命令。用测试扩展记录两种运行方式的 CLI 路径与工作目录，以 `--version` 验证该 CLI 为 `1.6.0`。 |
| 扩展命令与错误（AC-01、AC-02、AC-04、AC-06） | 在同一受 VS Code 信任的工作区加项目扩展、本地包和必失败命令。先运行确认失败，针对缺失的命令选择路径与交互结果补齐侧栏接入。 | 用两个干净 Pi 配置分别设 `defaultProjectTrust: "always"` 和 `"never"`，核对名称、描述、来源和条目数。项目扩展和本地包分别返回独有的预设结果。四种对话框分别验证两次尝试仅产生一次同 ID 答复、一次预设结果和零待答项。真实 Pi 集成用例记录转发给其 stdin 的帧，避免 Pi 忽略重复答复而使计数误通过。 |
| 模型工具与钩子（AC-05） | 先准备注册完整的测试扩展和能返回工具调用的固定模型，确认 fixture 在真实 Pi 中可用。再从侧栏执行，先运行确认失败，记录不符的模型、工具或通知断言。已通过的路径纳入迁移基线。 | 测试扩展通过 `pi.registerProvider` 注册 `fixture-ext` 及聊天模型 `fixture-tool-model`。模型选择器同一行的 label 和 description 分别精确等于 `fixture-tool-model` 与 `fixture-ext`。选择该模型后验证本地模型收到提问且返回注册工具调用，侧栏记录匹配预设工具名与结果，`tool_result` 钩子发出的预设 `notify` 可见。 |

AC-06 在命令提交前通过现有桌面 CDP 开始记录 VS Code 工作台错误通知，下一条普通提问得到 `prompt_result.accepted = true` 后结束记录。核对侧栏 `.entry.error` 包含预设错误文本、这段时间工作台新增的扩展宿主未处理异常通知为零、本地模型收到下一条提问。记录工作台通知的级别、来源和文本，在通知中心复核。将记录与侧栏错误文本、请求摘要保存到对应 E2E 报告目录，失败附 `desktop.log` 和工作台截图。 [桌面取证入口](../../../tests/e2e/desktop.ts)

### 属性测试（AC-02、AC-03、AC-06、AC-07）

| 文件与属性依据 | 合法输入生成器 | 断言 |
| --- | --- | --- |
| `tests/property/piRpc.test.ts`，RPC-P01 与可靠性 R-02 | 保留现有生成器。用含多字节字符、Unicode 换行和字符串转义的记录编码为 UTF-8，切点覆盖字符中间、LF 前后、单块多帧和末行暂缺 LF。 | 迁移后仍调用生产 `readJsonLines`。每次写入 `PassThrough` 后，收到的记录全等于原始值中已到 LF 的前缀，顺序一致且每条一次。 |
| `tests/property/piRpc.test.ts`，RPC 命令与响应约定 | 用 `fast-check` 生成 2～6 条合法请求及对应响应，覆盖重复命令名但不同 ID、混入合法 UI 事件、乱序应答与 UTF-8 分段。测试进程流收发生产 `PiRpc` 的字节。 | stdin 的每个完整行解码后与原命令字段一致，分配的 ID 唯一。每个 Promise 只由同 ID、同命令响应结算一次，事件保持输入顺序并独立交付。RPC-P01 继续独立检查分帧。 |
| `tests/property/agentClient.test.ts`，AC-02/03/06 与 RPC UI 约定 | 用可控 `AgentPort` 连接生成四种合法提示与相应答复值，插入重复提交、取消、快照重建、断开和重连。生成 `extension_error` 后接 `handled` 的命令路径。 | 有效提示在命令结算前即可回应。首次提交产生一次正确类型的原请求 ID 应答，重复提交、失效连接和非答复事件产生零条额外应答。关闭清除待答项，旧结果不能写入新快照。错误仍可见，空闲后可接受下一次提问。 |
| `tests/property/agentClient.test.ts`，SESSION-01/02 与可靠性 R-03 | 用受控 Promise 生成普通提问接受、`agent_end`、`agent_settled` 的合法顺序，在接受前后插入再次发送、停止或断开。`agent_end` 与 `agent_settled` 间可生成重试间隔。 | 普通提问在接受流程和轮次收尾都结束前无法再次提交。未结算接受请求时无 `abort`，结算后只向仍有效的连接发送。按 `prompt_result`、快照和记录下来的端口调用顺序判定。 |

每条从 300 次生成起步。用 `npm run test:property` 一并执行 RPC-P01 与新增属性，失败保留 `seed`、`path`、最小反例和被测版本，用 `FC_SEED`、`FC_PATH` 重放。将合法最小反例固定为回归用例。 [现有 RPC-P01](../../../tests/property/piRpc.test.ts) · [属性测试规则](../../verification/reliability-checklist.md#属性测试)

### AC-07 回归门禁与记录

- RPC-01/02、SESSION-01/02 用 `npm exec -- vitest run --project integration tests/integration/piRpc.test.ts tests/integration/agentClient.test.ts -t 'RPC-01|RPC-02|SESSION-01|SESSION-02'` 定向检查。四条继续使用受控子进程，均须执行且通过，保留原有乱序与分段、退出与 stderr、轮次收尾和中止顺序的断言。 [RPC 用例](../../../tests/integration/piRpc.test.ts) · [会话用例](../../../tests/integration/agentClient.test.ts)
- RPC-P01 用 `npm run test:property` 执行，保留原用例名与 300 次生成的回归覆盖。并运行 `npm run lint`、`npm run format:check`、`npm run check` 和 `npm test`，要求退出码为 `0`，目标用例均有通过记录。
- 按 README 构建并安装本次 VSIX，设置 `PI_E2E_EDITOR`、`PI_E2E_CLI` 和 `PI_E2E_VSIX`，运行 `npm run test:e2e -- -t 'E2E-01'`。报告中 E2E-01 必须为 `passed`，步骤验证辅助侧栏、选区随提问发送、磁盘文件修改、Markdown 与草稿清理，包内 CLI 的版本核对为 `1.6.0`。按 R-03/R-04 补跑 `npm run test:e2e -- -t 'E2E-02|E2E-03'`。 [运行方式](../../../README.md#开发验证) · [功能地图](../../verification/feature-map.md)
- 用 `npm ci` 和锁文件复现，桌面侧使用独立配置、临时工作区和回环固定模型。在独立干净运行环境重跑同一套门禁。检查报告中的目标用例均为 `passed`，新增跳过数为零。`--record-none` 只记录未执行。 [CI 取证约定](../../verification/ci-gate.md)
- 红灯、绿灯及属性反例存入 `test-results/001-pi-extension-rpc/<运行目录>/`。记录命令、AC/用例 ID、退出码、Git SHA 与工作区状态、Pi/Node/编辑器版本和 VSIX SHA-256。桌面结果引用 `test-results/e2e/<运行目录>/verification.json`、对应 `steps.json` 和日志或截图。

### 待验证风险

- **OPEN（AC-03）** 启动钩子阻塞的桌面用例需控制握手时限与终端输入。用可控连接先验证清理顺序，再用真实 Pi 钩子和干净终端取证。Pi 1.6.0 实测：启动钩子中 `await ctx.ui.confirm` 若不保活，发出 `extension_ui_request` 后进程以退出码 0 自行退出；保活则进程存活但 stdin 仍未接管，应答送不进去。两条路径都要在桌面用例中取证。
- **OPEN（AC-04、AC-05、AC-07）** 安装包与开发树的入口路径可能不同。以隔离 VSIX 的实际启动路径、模型条目和回归报告验收，固定模型服务监听回环地址并使用测试占位值。
