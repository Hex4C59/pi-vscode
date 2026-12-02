# 可靠性清单

根据变更文件和具体行为选择所有匹配的条目。同一次变更涉及多个条目时，每个用例运行一次即可。下面的来源指向当前实现约束或本地冒烟观察。后续由缺陷促成的条目，要补上事故或 PR 链接。

| 规则 | Diff 触发范围 | 验证方法与预期 | 来源 |
| --- | --- | --- | --- |
| R-01 侧栏注册和分发 | `package.json`、`.vscodeignore`、`src/extension.ts`、`scripts/esbuild.mjs`、`media/`，或 `src/host/vscode/chatHtml.ts` 的资源加载 | 用干净配置安装 VSIX 跑 `E2E-01`。辅助侧栏打开且脚本样式可用。包内含宿主、Webview、媒体和 Pi CLI，不含测试与报告。 | 上次安装包冒烟，`package.json` 的 `viewsContainers.secondarySidebar` |
| R-02 RPC 分帧和退出 | `src/host/pi/piRpc.ts`，或影响 RPC 类型与传输的依赖变更 | 跑 `RPC-01`、`RPC-02` 和 `RPC-P01`。分段 UTF-8 按 LF 解析，乱序按 ID 匹配，退出使未完成请求失败并带回 stderr。若影响正常回复路径，追加 `E2E-01`。 | `src/host/pi/piRpc.ts` 的 JSONL 解码与进程退出处理 |
| R-03 停止、重试和发送状态 | `src/session/chatSession.ts` 的轮次处理、停止或重试，`src/host/pi/piRpc.ts` 的命令链路，或 `src/webview/composer.tsx` 的发送控件 | 跑 `SESSION-01`、`SESSION-02` 和 `E2E-02`。等待 `agent_settled` 才恢复发送，`abort` 排在提问被接受之后，停止后模型连接关闭且可继续提问。 | `src/session/chatSession.ts` 中停止与提问接受的竞争处理 |
| R-04 侧栏恢复和会话重置 | `src/host/vscode/chatView.ts`、`src/host/vscode/chatHtml.ts`、`src/contracts/sidebar.ts`、`src/session/chatSession.ts` 的快照或新会话、`src/webview/sidebarState.ts` 的草稿或恢复 | 跑 `SESSION-01`、`E2E-03`、`E2E-04` 和 `E2E-13`。收起并重开保留本窗口历史与草稿，新会话清空历史；窗口重载后回到同一条会话，空会话身份不变；提交后编辑又改回原文时，成功回执不清空草稿。 | Webview 回收后的快照握手，`src/host/vscode/chatBridge.ts` 的 `ready`，`src/webview/sidebarState.ts` 的草稿版本 |
| R-05 选区和工作区边界 | `src/host/vscode/selection.ts`、`attachments.ts`、`chatView.ts` 的选区捕获与跳转，或 `src/extension.ts`、`package.json` 的工作区信任 | 跑 `SELECTION-01/02`、`SELECTION-P01/P02` 和 `E2E-01/19`。点击标签打开记录的范围，多根工作区的另一根会收到拒绝提示。真实模型请求使用未保存的选区快照和发送时的文件正文。修改工作区信任声明时，在受限工作区检查 Pi 不启动。分发用干净 VSIX 跑 `E2E-01/19`。 | [006 验收契约](../increments/006-editor-selection-references/spec.md) |
| R-06 Markdown 输出 | `src/webview/transcript/responseMarkdown.tsx`、`codeBlock.tsx`、`media/codeBlock.css`、回复里的链接或 HTML 内容安全策略 | 跑 `CODE-P01`、`E2E-01/36` 和 `LINK-01`。检查行内代码、净化后的正文、代码的预览与完整复制，以及点击文件链接后的跳转。 | [回复代码片段验收契约](../increments/021-response-code-blocks/spec.md) |
| R-07 扩展命令、待答提示和错误 | `src/session/chatSession.ts` 的 `pickCommand`、待答表或 `extension_error`，`src/host/vscode/chatBridge.ts` 的命令选择器，`src/webview/dialogView.tsx` 的待答区，`src/contracts/sidebar.ts` 的对应动作 | 跑 `AC-01`、`AC-02`、`AC-06`，并确认 `T036`、`T037` 仍通过。项目命令随 Pi 的项目信任出现或消失；同一条提示重复提交只写一帧、只出一条结果；失败命令显示带来源的错误，之后仍能提问。 | `tests/e2e/sidebar.test.ts` 的 `AC-01`～`AC-06` 与两次红灯修正 |
| R-09 模型与推理档位 | `src/session/chatSession.ts` 的设置方法、`src/host/pi/piAgent.ts` 的档位映射、`src/webview/modelPicker.tsx`、`src/webview/sidebarState.ts` 的候选匹配 | 跑 `SETTINGS-01`、`SIDEBAR-P01`、`E2E-32`。候选来自当前连接，未知模型或档位不写 Pi；忙时拒绝第二次设置；失败保留确认值；换模型后以 Pi 的 `get_state` 为准；旧会话回执不改当前候选。 | `tests/integration/chatSession.test.ts` 与 `tests/property/sidebarState.test.ts` |
| R-08 会话目标与切换 | `src/host/pi/piLauncher.ts` 的启动参数、`src/extension.ts` 的 `workspaceState`、`src/session/chatSession.ts` 的新建/切换/改名/命令后刷新、`src/host/vscode/chatBridge.ts` 的会话选择器、`src/webview/sessionPicker.tsx` 的会话与改名按钮 | 跑 `LAUNCH-01/02`、`HISTORY-01`、`SESSION-03`～`SESSION-06`、`SESSION-P01`、`E2E-05`、`E2E-06`、`E2E-07`、`E2E-08`、`E2E-09`、`E2E-11`。启动目标按文件、ID、接续三种生成；新建后旧会话仍可恢复；切换后只显示目标历史并写入目标文件；取消切换保留当前会话；改名同步标题、选择器和 `session_info`；扩展命令在 `handled` 后才跟随切换。 | `tests/e2e/session.test.ts` 与 `tests/integration/chatSession.test.ts` |
| R-10 写入审批 | `src/host/pi/toolPermissions.ts`、`src/host/pi/writeApprovalProtocol.ts`、`src/host/vscode/changePreview.ts`，或会话与侧栏的审批动作和状态 | 跑 `APPROVAL-P01`、`E2E-01`、`E2E-14/15/16`。只有当前有效请求可打开 Diff 并应答一次。拒绝、停止或外部改动需要保留实际文件，只有当前预览获准才写入。用干净 VSIX 验证 `E2E-01/14`。 | [004 验收契约](../increments/004-write-approval/spec.md) |
| R-11 侧栏文件引用 | `src/host/vscode/attachments.ts`、`src/webview/fileReferenceQuery.ts`，或查询、选取和引用提交的消息及草稿状态 | 跑 `FILES-01/02`、`FILES-P01/02/03`、`E2E-17/18`。候选只来自 Pi 的工作区。实际请求包含保留的引用及发出时的磁盘文本。读取失败保留草稿与引用，只有匹配且未再编辑的成功提问才清空两者。分发变更用干净 VSIX 跑 `E2E-01/17/18`。 | [005 验收契约](../increments/005-sidebar-file-references/spec.md) |
| R-12 斜杠命令补全 | Pi 扩展命令筛选、`search_commands` 及其回执、`src/webview/commandQuery.ts`，或候选的草稿和键盘处理 | 跑 `COMMAND-01/02`、`COMMAND-P01/P02`、`E2E-20/21`、`AC-02` 和 `E2E-17`。候选来自当前会话和 Pi 的项目信任决定。选择后保留参数和引用，恢复光标，再提交执行。验证旧查询失效、命令选择器一次 Enter 提交及 `@` 文件选择。分发变更用干净 VSIX 跑 `E2E-20/21`。 | [007 验收契约](../increments/007-slash-command-completion/spec.md) |
| R-13 图片附件 | `src/host/vscode/attachments.ts` 的图片签发和有界读取，图片选择与草稿消息，或 `src/host/pi/piAgent.ts` 的模型能力及 `prompt.images` 映射 | 跑 `IMAGE-01/02/03`、`IMAGE-P01/P02` 和 `E2E-22/23`。真实请求核对文字引用、图片 MIME 和字节。格式错误、文件超限、读取失败与文本模型拒绝时，草稿和附件可继续使用。干净 VSIX 跑 `E2E-22/23` 及 `E2E-01/14/17/18/19/20/21`，检查选区、文件引用、命令补全和写入审批。 | [008 验收契约](../increments/008-image-attachments/spec.md) |
| R-14 粘贴截图 | `src/webview/composer.tsx` 的粘贴动作、`chatApp.tsx` 和 `sidebarState.ts` 的图片等待与回执、`src/host/vscode/attachments.ts` 的图片快照 | 跑 `PASTE-01/02`、`PASTE-P01/P02` 和 `E2E-24`。检查普通文本粘贴、截图替换、格式和容量错误、旧回执及侧栏恢复。真实 Pi 请求的图片与浏览器粘贴事件所交付的数据一致。用干净 VSIX 复验 `E2E-22/23/24` 和 `E2E-01/14/17/18/19/20/21`。 | [009 验收契约](../increments/009-clipboard-screenshots/spec.md) |
| R-15 插话、追加与停止全部 | `src/session/chatSession.ts` 的提交分流与停止、`src/host/pi/piAgent.ts` 的队列命令、`src/webview/composer.tsx` 的模式与队列区、`src/webview/sidebarState.ts` 的草稿回填 | 跑 `QUEUE-01`～`QUEUE-06`、`QUEUE-P01/P02` 和 `E2E-25`。普通提问只在空闲提交，插话与追加只在运行中提交。队列来自 `queue_update`，停止先 `clear_queue` 再 `abort`，取回文字追加到草稿。旧连接事件不改当前队列。用干净 VSIX 跑 `E2E-25` 和 `E2E-01/02`。 | [010 验收契约](../increments/010-queue-and-steering/spec.md) |
| R-16 工具权限与切换 | `src/host/pi/toolPermissions*.ts`、`piLauncher.ts`、`piAgent.ts` 的权限就绪，`chatSession.ts` 的权限、重启与停止，或模式选择消息与组件 | 跑 `PERMISSION-01`～`PERMISSION-08`、`PERMISSION-P01/P02/P03`、`E2E-26/27`。只读只放行来源为内置的 read/grep/find/ls；确认前不执行，嵌套调用也确认；停止时先清队列、发 abort，再取消工具审批；空闲重启等旧进程退出，保持会话、模型与档位；旧事件不改新状态。干净 VSIX 跑 `E2E-01/14/26/27`。 | [011 验收契约](../increments/011-tool-permissions/spec.md) |
| R-17 编辑器诊断引用 | `src/host/vscode/diagnostics.ts`、`chatView.ts` 的编辑器选择、诊断附件的桥接或草稿处理 | 运行诊断集成和属性测试及 `E2E-28/29`。核对未保存快照、读盘失败重试、四级诊断的候选顺序与模型请求。用干净 VSIX 回归选区和文件引用 `E2E-17/18/19`。 | [012 验收契约](../increments/012-editor-diagnostic-references/spec.md) |
| R-18 Pi 插件设置 | `src/host/pi/piPlugins.ts`、`piPluginsWorker.ts`、`src/host/vscode/chatBridge.ts` 的插件消息、`src/webview/settingsView.tsx`、`chatApp.tsx` 的插件状态，或 Pi SDK 与 `packages` 配置格式升级 | 跑 `PLUGINS-01`～`PLUGINS-04`、`HOST-01`、`SETTINGS-VIEW`、`E2E-12`。读取 Pi 实际用户级与项目级包；安装和移除同时携带来源与作用域；无工作区拒绝项目级写入；操作串行，失败保留清单；本地来源按作用域基准目录还原后移除；变更提示下次启动生效。 | [018 验收契约](../increments/018-plugin-settings/spec.md) |
| R-19 模块依赖边界 | `scripts/check-architecture.mjs`、`src/` 的目录划分、`src/contracts/` 或 `src/shared/` 的导出、端口文件的归属 | 跑 `npm run check` 和 `ARCH-01`～`ARCH-03`。真实仓库能通过，越层导入、契约运行时导出和循环引用都能被逐条指出；新增目录或改变端口归属时同步规则表与目标架构。 | [025 验收契约](../increments/025-architecture-alignment/spec.md) |
| R-20 文档链接 | 改动、移动或删除 Markdown、`src/` 文件、`docs/` 目录，或调整章节标题时 | 跑 `DOC-02`。仓库内所有 Markdown 的相对链接都指向存在的文件，带锚点时指向存在的标题；围栏代码块里的示例链接不计。`test-results/` 不入库，其中的报告不当作证据链接。 | [025 验收契约](../increments/025-architecture-alignment/spec.md) |

选择示例。修改 `src/host/pi/piRpc.ts` 的分帧实现时选 R-02。修改 `src/webview/sidebarState.ts` 的草稿恢复时选 R-04，修改 Markdown 则选 R-06。修改 `package.json` 的侧栏注册或打包脚本时选 R-01。修改会话启动参数、`workspaceState` 或切换流程时选 R-08。改 `src/` 的目录划分、端口归属、`contracts/` 与 `shared/` 的导出时选 R-19。

用例位置：`RPC-01`、`RPC-02` 在 `tests/integration/piRpc.test.ts`，`RPC-P01` 在 `tests/property/piRpc.test.ts`；`LAUNCH-01/02` 在 `tests/integration/piLauncher.test.ts`；`SESSION-01`～`SESSION-06`、`HISTORY-01`、`TRANSCRIPT-01` 在 `tests/integration/chatSession.test.ts`、`piSessionHistory.test.ts`、`transcript.test.ts`；属性在 `tests/property/chatSession.test.ts` 和 `transcript.test.ts`；`E2E-01/02/03` 与桌面验收 `AC-01`～`AC-06` 在 `tests/e2e/sidebar.test.ts`，`E2E-04`～`E2E-09`、`E2E-11` 在 `tests/e2e/session.test.ts`；对话框真实 Pi 帧计数在 `tests/integration/piExtensionDialogs.test.ts`。文件引用的集成、属性与桌面用例在各自目录的 `fileReferences.test.ts`。混合选区引用在各自目录的 `selectionReferences.test.ts`。命令补全用例在各自目录的 `commandCompletion.test.ts`。图片附件用例在各自目录的 `imageAttachments.test.ts`。粘贴截图用例在各自目录的 `clipboardScreenshots.test.ts`。插话、追加与停止全部的用例在 `tests/integration/queueSession.test.ts`、`tests/integration/piQueue.test.ts`、`tests/integration/queueUi.test.ts`、`tests/property/queueSession.test.ts` 和 `tests/e2e/queueSteering.test.ts`。插件设置的用例在 `tests/integration/piPlugins.test.ts`、`tests/integration/chatHost.test.ts`、`tests/integration/webviewComponents.test.ts` 和 `tests/e2e/pluginSettings.test.ts`。模块依赖边界的用例在 `tests/integration/architecture.test.ts`。文档链接的用例 `DOC-02` 在 `tests/integration/docsLinks.test.ts`。

## 属性测试

当同一条规则需要对多种输入或事件顺序成立时，用属性测试搜索反例。适合检查编解码往返、输入或状态的不变量、重复操作的幂等性，以及优化实现与参考结果的等价性。上表要求的集成测试和 E2E 仍按对应条目运行。

1. **先写契约。** 从协议、已确认的用户需求或文档约定写出合法输入、必须成立的属性和可观察结果。读实现是为了找测试入口和诊断反例，预期值由契约独立确定。
2. **把属性写成测试。** 在 `tests/property/` 用 Vitest 和 `fast-check` 编写用例。`npm test` 运行属性测试，也可用 `npm run test:property` 单跑。每条可从 300 次起步，按耗时调整。生成器要主动覆盖业务边界，例如跨块的多字节字符和可控的事件顺序。
3. **复现并判断失败。** 保存 `seed`、`path`、缩减后的反例和被测版本，用同一用例重放。合法输入违反契约时，把反例补成固定回归用例再修实现。输入超出约定或断言有误时，修正测试并记录依据。通过时也检查断言能否抓住预期错误，例如临时逐块解码 UTF-8，确认分帧用例能发现跨块字符损坏。
4. **评审属性和证据。** 检查属性的来源、生成器覆盖的边界和预期值的计算方式。受保护的 CI 按门禁文档选用基础分支的基准用例。 [CI 门禁](ci-gate.md#绑定被测提交和验收版本)

| 优先用例 | 生成输入 | 应观察到的结果 |
| --- | --- | --- |
| R-16 工具权限判定 | 生成模式、工具来源、同名覆盖、参数和批准/拒绝/取消；生成切换、迟到事件和审批结算的顺序。 | 只读只允许真正的内置只读工具，第三方提示不绕过确认；审批只能回答一次。模式切换等旧连接退出，原会话身份不变，旧事件不影响当前模式。 |
| R-02 JSONL 分帧 | 将合法消息编码为 UTF-8 字节，按生成的切点送入生产代码使用的解码与分帧逻辑。覆盖多字节字符中间、LF 前后、单块多帧，以及最后一帧暂缺 LF。 | 每次送入数据后，已收到 LF 的消息按原顺序恰好交付一次，内容与源消息一致。用源消息及其已知的字节结束位置计算预期。 |
| R-03 正常回复的发送状态 | 生成符合协议的提问接受、`agent_end`、`agent_settled` 与再次发送尝试的顺序。 | 正常回复在 `agent_settled` 前拒绝再次发送，结束后恢复可发送。通过公开状态和 `prompt_result` 验证。 |
| R-07 扩展提示的应答 | 生成 `select`、`confirm`、`input`、`editor` 四种提示和匹配答复，插入重复提交、未知 ID、快照重建、断开重连与非待答通知。 | 首次答复在命令结算前按原 ID 和对应字段写一次，重复与失效答复为零；断开后清空待答项，旧连接的结果不改新快照。 |
| R-07 扩展错误的来源 | 生成 `extension_error` 的文本、来源文件和事件名，后接 `handled` 的提问确认。 | 错误条目含原文和来源，侧栏回到空闲，下一条普通提问仍被接受。 |
| R-10 审批请求关联 | 生成合法的审批 ID、原文与拟写内容。重开页面并插入未知、重复或已结算 ID 的打开预览与应答动作。生成批准、拒绝、工具结束、停止和断开的顺序。 | 新页面恢复正在等待的请求。当前预览和原始 ID 一致。失效请求不能打开预览或发送应答。 |
| R-11 文件候选和提问回执 | 生成合法的 Unicode 草稿、查询范围、引用列表和乱序结果，加入光标移动、编辑、关闭和工作区变化。 | 只有当前查询的结果可显示和选择，替换仅影响查询范围。只有匹配且未再编辑的成功提问清空文字与引用。 |
| R-11 文件正文 | 生成含 Unicode、换行和连续反引号的文本与相对路径，按选择顺序组成一次提问。 | 能逐项读回原问题、路径和完整正文，文件顺序同提交。 |
| R-05 混合引用 | 生成同一行与多行选区、行首和行内的结束位置、正文与提交回执。加入其他宿主的选区和草稿修改。 | 标签计入实际选中的行，正文按提交顺序完整保留。只有同一宿主的选区可加入草稿，匹配且未再编辑的成功回执才清理文字与两种引用。 |
| R-12 命令候选与补全 | 生成含 Unicode 的命令片段、命令名内与参数区的光标、空白与参数。加入移动光标、编辑、失焦关闭、会话切换和乱序回执。 | 只有当前查询可显示和选取候选。补全替换完整命令名，保留后缀与引用，再由用户提交。 |
| R-13 图片字节和草稿回执 | 生成 PNG 字节、文字与引用顺序，加入更换图片、移除图片、编辑草稿、切换宿主和乱序回执。 | 图片载荷逐字节等于磁盘内容且标为 PNG，文字引用保持相对顺序。宿主范围和共享额度限制附件，匹配且未再编辑的成功回执才清除草稿与附件。 |
| R-14 截图快照与等待 | 生成截图字节、原引用个数和图文草稿，加入旧提问回执、过期粘贴结果、成功和失败结果以及宿主变化。 | 粘贴启动即保护草稿，等待期间无法再次提交。匹配结果才可换图，额度或格式错误保留原附件。发送使用粘贴时的原始字节。 |
| R-15 提交分流与队列缓存 | 生成普通提问、插话、追加、`queue_update`、`agent_settled`、停止与断开的顺序和文本。 | 普通提问只在空闲被接受，插话与追加只在运行中被接受，拒绝时零命令。队列等于最近一次 `queue_update`，结算和断开清空。停止先 `clear_queue` 再 `abort`，回填文字按插话在前、追加在后。 |
