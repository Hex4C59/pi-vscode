# 侧栏文件引用 — 技术方案

## Technical Context

| 环境 | 约定与来源 |
| --- | --- |
| 工作区 | `src/extension.ts` 在窗口启动时用第一个 `WorkspaceFolder` 作为 Pi 的工作目录。 |
| 页面与会话 | 既有 React 草稿版本、Webview 状态、宿主私有回执和 `ChatSession` 的轮次状态。 |
| 验证 | 真实 Pi 与回环模型的桌面用例、Vitest、fast-check。 [需求契约](spec.md) |

## Constitution Check

- 按 [验收标准](spec.md#acceptance-criteria) 先记录用户动作和结果，在 004 基线上确认红灯，再改实现。生成合法的查询、回执顺序和文件内容来验证不变量。
- Webview 只传查询、文字和引用标识。宿主保留文件路径、校验归属并读取正文。`session/` 不依赖 VS Code、Node 或 Pi SDK。
- 沿用草稿回执、Pi 文本提问和写入审批。同步更新调用方、测试和文档，用干净 VSIX 验证入口与主题样式。

## Architecture & Module Breakdown

`Composer` 从光标识别 `@` 查询，页面防抖后请求宿主候选。候选由宿主签发标识，选中时以引用卡片替换草稿里的查询。提交时会话先占用 `working`，宿主解析标识、校验文件并拼出文本提问，会话核对发起上下文后走原有的 Pi 接受与审批流程。

| 路径 | 职责 |
| --- | --- |
| `src/host/vscode/attachments.ts`、`chatView.ts` | 用当前根目录的 `RelativePattern` 搜索，过滤并排序候选，签发和解析引用。按权限范围读取有大小上限的文本。 |
| `src/host/vscode/chatBridge.ts`、`src/contracts/sidebar.ts` | 校验查询和提交动作，取消旧搜索，向当前绑定发送工作区标识、候选和提问回执。 |
| `src/session/chatSession.ts` | 在异步准备完成前占住会话，确认连接和会话仍有效后再提交给 Pi。 |
| `src/webview/composer.tsx`、`fileReferenceQuery.ts` | 提取光标处的查询，显示可操作的候选和引用，处理键盘、鼠标、焦点与输入法。 |
| `src/webview/chatApp.tsx`、`sidebarState.ts`、`useSidebar.ts` | 调度查询，合并回执，保存草稿和其引用，核对当前查询与提交版本。 |

## Data Model（如适用）

- 宿主实例的 `scopeId` 标记当前工作区和标识有效期。引用 `{ id, path }` 使用宿主标识和面向用户的相对路径。相同路径在同一宿主中复用标识。已保存的引用随同窗口侧栏重开恢复。
- 活动查询记录 `requestId`、`scopeId`、草稿版本及查询范围。光标必须是单点。查询由草稿开头或空白后的 `@` 发起，关键词是光标前的非空白串。选择时删除整个查询范围，并把光标放在原起点。旧输入、关闭或工作区变化使候选失效。
- 提交记录 `requestId` 和草稿版本。草稿文字或引用有编辑就推进版本。匹配的成功结果只清理未编辑的整份草稿，失败保留并显示错误。

## API / Interface Contracts（如适用）

- `file_reference_scope { scopeId }` 随 `ready` 交付，空标识表示无工作区。`search_files { requestId, scopeId, query }` 对应 `file_search_result { requestId, scopeId, items | error }`。默认文件排除规则生效，按大小写无关的字面子串过滤相对路径，最多返回 20 条。
- `prompt { requestId, text, fileIds }` 只使用宿主已签发的 ID，最多 4 项。`prompt_result` 带接受状态，可附失败原因。宿主对引用确认实际文件在根目录内，读取最多 32 KiB 的严格 UTF-8 文本，接受空文件，拒绝 NUL 和非普通文件。读取任一项失败就结束整个提交。
- 每个文件由 JSON 字符串形式的路径和围栏正文表示，按提交顺序追加。围栏长于正文里任意连续的反引号。保留原问题和文件正文。命令草稿带引用时提示先移除。

## Key Technical Decisions

- **按实际路径校验，在发送时读盘。** 搜索和读取检查工作区归属及实际路径。引用应反映当前保存的文件，删除、越界和读盘失败应由发送回执明确报告。
- **候选焦点留在输入框。** 约 150 ms 防抖，方向键移动高亮，Enter 选择，Esc 关闭。Shift+Enter 换行，组词期间保留输入法行为。
- **用一份草稿版本保护文字和引用。** 等待回执时仍可修改两者。选区和文件引用共用文本围栏规则。

## Risks & Open Items

| 风险 | 验证 |
| --- | --- |
| 同名项、链接或发给宿主的任意标识指向错误文件。 | 在多根工作区和临时目录验证归属、重定向、无效标识、二进制和大小边界。 |
| 候选和接受回执乱序或页面重建。 | 生成请求与编辑序列，验证只显示当前候选、只清理匹配版本。桌面用例确认失败后重开可重试。 |
| 窄栏、设置切换或输入法影响候选和提交。 | 验证光标、键盘和移除入口，在干净配置安装当前 VSIX 并走通原选区和新增路径。 |
