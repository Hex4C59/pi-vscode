# 编辑器诊断引用 — 技术方案

## Technical Context

- 既有代码库使用 VS Code 扩展宿主、React 侧栏和 Pi RPC。`chatView.ts` 保存侧栏取得焦点前的编辑器，`attachments.ts` 管理当前宿主签发的引用 ID，`preparePrompt` 按草稿中的 ID 顺序生成提问。
- 本次新增使用 `vscode.languages.getDiagnostics(uri)` 读取该文档的诊断，使用 `window.showQuickPick` 展示多条候选。两者均由 VS Code 提供。
- 输入契约见本目录 `spec.md`。四级诊断、4 项共享额度和消息加代码的 32 KiB 上限来自 AC-01 至 AC-07。

## Constitution Check

- 工作区归属、磁盘真实路径、附件额度和 webview 消息在既有边界校验。诊断选择取消作为正常返回处理，失败沿用附件错误提示和草稿重试路径。
- 首个开发用例为 AC-07。先记录同位置、同消息的两条引用未能生成预期请求的失败证据，再实现并运行回归。属性测试覆盖范围、排序、字节上限与快照不变性，桌面测试核对实际模型请求。
- 沿用项目 TypeScript、中文注释和 Prettier 约定。引用生命周期跟随当前宿主的 `scopeId`。收起侧栏后可恢复引用，整窗重载按现有附件规则重新添加。

## Architecture & Module Breakdown

1. `src/host/vscode/chatView.ts` 向桥接层提供诊断选择能力。新增的 `src/host/vscode/diagnostics.ts` 从编辑器主光标和文档 URI 取得光标行候选。对非空范围采用左闭右开语义，跨行范围终点在下一行第 0 列时，最后覆盖行是上一行。零宽诊断归属其起始行。
2. 对命中的候选按严重程度、起始行、起始列升序稳定排序。单项直接选中。多项的原生选择器用文字展示中文等级、从 1 开始的行列和消息。选择时用同一版 `TextDocument` 截取首尾覆盖行的完整文本，保留行间原有换行。等待选择期间若文档版本变化，提示重新选择，以免将旧诊断配上新代码。
3. `chatBridge.ts` 将所选快照交给 `attachments.ts`。宿主校验文件属于 Pi 工作区、消息与代码的 UTF-8 总字节数符合上限，然后签发 ID。`sidebarState.ts` 使用现有引用列表与总额度。`composer.tsx` 提供「＋ 诊断」按钮和可展开的文字预览，移除操作按 ID 定位。
4. 发送时宿主按已有 `referenceIds` 顺序查找快照，将诊断写成文本引用块，与文件和选区一起交给 `preparePrompt`。同位置、同消息的警告和错误各有独立 ID。读取另一附件失败时，整个请求沿用现有失败回执，保留草稿以便重试。

## Data Model（如适用）

| 数据 | 字段与用途 |
| :--- | :--- |
| 编辑器候选 | 宿主中的文档、文档版本、诊断范围、原始消息和 VS Code 严重程度。候选只在一次选择期间有效。 |
| 诊断引用 | `kind: "diagnostic"`、`id`、工作区相对 `path`、从 1 开始的 `startLine`、`endLine`、`severity`、`message`、`codeText`。宿主生成后供预览和发送共用。 |
| 等级映射 | `Error` 对应错误，`Warning` 对应警告，`Information` 对应信息，`Hint` 对应提示。请求使用英文枚举名，预览和候选使用同一映射生成中文。 |

## API / Interface Contracts（如适用）

- webview 发 `attach_diagnostic`，附带 `requestId` 和 `scopeId`。选择期间禁止重复添加和提交。成功回执 `diagnostic_added` 在一次状态更新中加入快照并解除等待。取消或失败由 `diagnostic_settled` 解除等待，失败时显示原因。仅接受当前宿主与该次请求的回执。
- 宿主处理当前编辑器，无活动文件、文件不在 Pi 工作区或光标行无候选时给出对应提示。用户取消选择即结束本次操作。
- `Attachments.addDiagnostic(snapshot)` 返回 `SidebarDiagnosticReference`。消息与代码的字节数分别计算后相加，恰好 32768 字节可加入，超出一个字节即提示超限。成功后 `diagnostic_added` 携带 `scopeId` 和引用，侧栏在作用域匹配时按 ID 追加。已有四项时保留原列表并提示额度已满。
- 预览展示等级、相对路径、行号、原始消息和代码，按普通文本渲染。`prompt` 沿用既有 `referenceIds`。宿主从自己的快照构造引用块，以路径、行号和英文等级标识该项，并保留消息、代码及换行。验收以回环模型收到的请求为准。

## Key Technical Decisions

- 原生 Quick Pick 支持键盘选择、取消和可访问的文字标签。自建 webview 候选列表会额外引入跨进程选择状态。
- 每次添加都签发 ID。按位置或消息去重会合并 AC-07 中两次独立的观察结果。严重程度只决定候选展示顺序，草稿中的顺序始终由用户的添加操作决定。
- 宿主保存正文，同时将已通过额度检查的快照交给侧栏预览。提交时重新查询诊断或从磁盘读取代码，都会丢失用户添加时看到的内容。

## Risks & Open Items

- 控制编辑器焦点和异步诊断刷新会影响桌面用例。用未保存 TypeScript 类型错误验证真实提供方路径，在可控测试中用同一消息依次生成四级诊断，分别核对选择、预览与请求。桌面步骤等待可观察的候选或诊断出现。
- 多行消息、空范围、末行第 0 列及非 ASCII 文本容易掩盖行号和大小误差。属性测试用独立的行号及 UTF-8 字节计数预期断言，失败时保存 seed、path 和缩减后的反例。
