# 编辑器选区引用 — 技术方案

## Technical Context

| 环境 | 约定与来源 |
| --- | --- |
| 工作区 | 扩展入口把窗口的第一个工作区文件夹交给 Pi 和侧栏。 |
| 输入 | 005 的 React 草稿、`@` 文件候选、宿主签发的引用 ID 和提问回执。 |
| 验证 | Vitest、fast-check、真实 Pi 和回环模型的 VSCodium 桌面用例。见 [需求契约](spec.md)。 |

## Constitution Check

- 先列明用户路径，在 005 源码上确认失败，再修改实现。为混合引用的身份、顺序、正文和回执时序生成测试输入。
- VS Code 接入层捕获选区，宿主保存正文和范围。会话继续处理文本提问和轮次状态，Webview 接收显示信息和标识。
- 将已有 `E2E-01` 的选区断言改为引用可见、草稿原文保留，同时覆盖本来就有的模型请求、编辑、Diff 与审批。发布形态用干净 VSIX 验证。

## Architecture & Module Breakdown

`PiChatView` 从最近活跃的文件编辑器读取主选区。`attachments.ts` 按 Pi 根目录校验来源并签发选区标识。页面在 `@` 文件的列表中显示新引用，跳转时只发送 ID，由宿主检查位置并让 VS Code 选中保存的范围。提交时宿主解析全部 ID，保留选区快照、读取所选文件，再组成一次 Pi 文本提问。

| 路径 | 职责 |
| --- | --- |
| `src/host/vscode/selection.ts`、`chatView.ts` | 读取文件编辑器中的一份主选区。通过 VS Code 打开源文档并选中范围。 |
| `src/host/vscode/attachments.ts` | 统一签发和解析引用。捕获和跳转时检查工作区归属与实际路径。选区快照随宿主有效，`@` 正文在发送时读取。 |
| `src/host/vscode/chatBridge.ts`、`src/contracts/sidebar.ts` | 按绑定交付选区和搜索结果。跳转与提交使用宿主标识。 |
| `src/webview/composer.tsx`、`chatApp.tsx`、`sidebarState.ts`、`useSidebar.ts` | 共用列表、移除操作、草稿版本和 Webview 持久化。 |

## Data Model（如适用）

- 文件引用携带 `kind: "file"`、`id` 和相对路径。选区引用携带 `kind: "selection"`、`id`、相对路径和一基首尾行号。多行选区结束在下一行行首时，标签只计入实际选中文本的行。
- 宿主另存文件位置、零基终点和起点（行与 UTF-16 列偏移）及选区正文。跳转用当前 VS Code 文档校验范围。每次捕获生成新 ID，允许同一位置保存不同的文本快照。
- 草稿文字和引用列表共用编辑版本，列表按添加顺序保存。文字与有效宿主标识可在同一窗口重开侧栏后恢复。新宿主的 `scopeId` 会要求重新选择引用。

## API / Interface Contracts（如适用）

- `reference_scope { scopeId }` 随 `ready` 交付。`attach_selection` 请求当前选区，`selection_added { scopeId, reference }` 回发起绑定。`open_reference { id }` 只接受当前宿主签发的选区 ID。选择无效或无法跳转时由工作台显示提示。
- `search_files` 和 `file_search_result` 继续用于 `@` 候选。`prompt { requestId, text, referenceIds }` 提交最多 4 个引用。输入问题和命令的规则沿用 005。任一项校验或读盘失败，本次请求整体失败。
- 提问以原问题开头，按提交顺序追加每个引用的 JSON 字符串标签与正文围栏。文件标签为相对路径，选区标签包含行号。围栏长于正文中的连续反引号。

## Key Technical Decisions

- **在添加时捕获选区。** 用户所选的内容可能仍在编辑器缓冲区。发送和跳转分别读取快照正文与保存的坐标。
- **让宿主解析标识。** 编辑器位置和正文直接来自宿主所见的文档，页面只负责选择已经展示的引用。
- **沿用一份草稿版本和四项额度。** 使用同一个列表处理文件与选区，新增和移除引用遵循已经验证过的回执规则。

## Risks & Open Items

| 风险 | 验证 |
| --- | --- |
| 文档包含未保存修改、选区方向反转或选到下一行行首 | 用桌面跳转和生成的范围验证显示行号、范围和快照。 |
| 多根、根外链接、文件删除或绑定重建 | 宿主集成用例覆盖边界，桌面用例验证移除、失败重开、重试和重载。 |
| 改动影响原有文件查询和审批 | 回归 `E2E-01/17/18` 和完整桌面套件，安装产物复验。 |
