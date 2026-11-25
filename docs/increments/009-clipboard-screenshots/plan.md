# 粘贴截图 — 技术方案

## Technical Context

| 环境 | 约定与来源 |
| --- | --- |
| 输入 | VS Code Webview 的 `paste` 事件带有 `clipboardData.files`。React 输入框读取用户本次粘贴的图片。 |
| 附件 | 008 已有宿主签发的图片引用、四项额度、PNG/JPEG 文件头验证与 Pi 模型能力检查。 |
| 验证 | Vitest、fast-check、独立 VSCodium、真实 Pi `1.6.0` 与回环模型。 [需求契约](spec.md) |

## Constitution Check

- 在 008 基线上确认新增用例失败，再接入粘贴。
- 图片读取、大小和格式错误沿用草稿错误区。输入区操作继续复用现有附件栏。
- 粘贴中的字节只在 Webview 到宿主的消息中传输，页面持久状态保存标签和标识。

## Architecture & Module Breakdown

输入框从粘贴事件取得图片文件并读取字节。宿主根据容量和文件头校验，保存字节快照并返还图片引用。随问题发送时，宿主以同一个图片载荷接口处理文件和剪贴板来源。

| 路径 | 职责 |
| --- | --- |
| `src/webview/composer.tsx`、`src/webview/chatApp.tsx` | 从粘贴事件取图，限制读取大小。等待宿主结果期间保留编辑并暂停发送。 |
| `src/webview/sidebarState.ts` | 按宿主范围和请求关联粘贴结果，复用图片替换逻辑，保护草稿版本。 |
| `src/contracts/sidebar.ts`、`src/host/vscode/chatBridge.ts` | 在当前页面绑定传输图片字节并返回匹配结果。 |
| `src/host/vscode/attachments.ts` | 共用图片容量和 MIME 检查。保存剪贴板提供的字节，准备 Pi 所需图片数据。 |

## Data Model（如适用）

- 剪贴板图片沿用 `SidebarImageReference`，名称为「剪贴板截图」。宿主保存图片快照，文件选择仍以磁盘路径为来源。
- 页面一次等待一个粘贴请求。读取开始时推进草稿版本。回执按请求 ID 和宿主范围匹配。
- 每次签发截图时，宿主保留页面当前选中的截图以及本次签发的截图。这样在页面被回收时，已显示的标签仍能找回字节，宿主同时保留最多两份截图。

## API / Interface Contracts（如适用）

- `paste_image { requestId, scopeId, bytes, retainedImageId? }` 传输 `ArrayBuffer`。`retainedImageId` 对应发起请求时附件栏显示的图片。
- `paste_image_result` 回发 `requestId`、`scopeId` 以及图片引用或错误。页面读取剪贴板文件失败时，以该请求结束读取状态。
- `prompt` 继续只传问题与引用 ID。宿主为剪贴板来源选用已验证的快照，为文件来源读取当前磁盘内容。

## Key Technical Decisions

- **在粘贴动作中取图。** `ClipboardEvent` 交付本次用户操作的数据。文本粘贴交给输入框的默认操作。
- **以剪贴板交付的字节为准。** 系统可能在粘贴前重编码图片。应用在收到粘贴事件后保存和发送同一份字节。
- **继续使用宿主范围和草稿版本。** 粘贴触发新的编辑版本。结果只有在原请求仍有效时才进入附件栏。

## Risks & Open Items

| 风险 | 验证 |
| --- | --- |
| 粘贴字节跨 Webview 消息时被重新编码或丢失。 | 桌面用例记录粘贴事件的字节，核对真实 Pi 的回环请求。 |
| 旧提交或宿主结果先于新截图到达。 | 属性测试生成宿主变化、草稿编辑与乱序回执。 |
| 拒绝一张截图时影响原图片。 | 集成用例逐次验证格式、容量和上一张的可用性，桌面用例检查失败提示及重试。 |
