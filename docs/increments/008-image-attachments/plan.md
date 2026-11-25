# 图片附件 — 技术方案

## Technical Context

| 环境 | 约定与来源 |
| --- | --- |
| 附件 | 007 的 `createAttachments()` 由宿主签发 ID。页面状态按宿主范围保存引用和草稿。 |
| Pi | 随包 Pi `1.6.0` 的 RPC `prompt` 接受 `images: ImageContent[]`。`get_state.model.input` 提供当前模型的输入能力。 |
| 验证 | Vitest、fast-check、独立 VSCodium 和本地回环模型。见 [需求契约](spec.md)。 |

## Constitution Check

- 在 007 基线上先跑失败用例，再接入图片选择和发送。
- 文件选择由 VS Code 发起。页面使用宿主签发的 ID 和文件名，图片字节在宿主与 Pi 之间传递。
- 文件读取、容量和模型能力验证从同一发送请求返回结果，沿用草稿版本与请求 ID 匹配。

## Architecture & Module Breakdown

工作台打开单选文件对话框，宿主记录选择的本地图片并返回标签。提交时宿主按 ID 解析附件，准备引用文字和图片。会话根据 Pi 当前确认的模型能力决定是否送交 `prompt`，使用已有提问回执更新页面。

| 路径 | 职责 |
| --- | --- |
| `src/host/vscode/chatView.ts`、`src/host/vscode/chatBridge.ts` | 选择本地 PNG 或 JPEG，向发起的页面绑定交付带宿主范围的图片引用。 |
| `src/host/vscode/attachments.ts`、`src/contracts/sidebar.ts` | 签发图片标识，按文件头识别 MIME，限定读取大小，分别提供文字与图片载荷。 |
| `src/session/agentPort.ts`、`src/session/chatSession.ts`、`src/host/pi/piAgent.ts` | 从 Pi 的模型信息取得图片输入能力，随原提问转发二进制内容的 Base64 表示。 |
| `src/webview/chatApp.tsx`、`src/webview/composer.tsx`、`src/webview/sidebarState.ts` | 显示图片按钮和标签，在同一草稿中替换、移除并根据回执保留附件。 |

## Data Model（如适用）

- 图片引用包括 `kind: "image"`、宿主生成的 `id` 和文件名。宿主保存选择时解析的本地路径，页面保存 ID 和显示字段。
- 四项引用中最多一项是图片。重新选择时用新图片替换该项。文字引用的顺序用于构造正文。
- 提交载荷为文字和可选图片数组。每张图片由 `type: "image"`、`mimeType` 和 Base64 `data` 表示。

## API / Interface Contracts（如适用）

- `attach_image` 打开单选对话框。成功时发送 `image_added { scopeId, reference }`。取消时本次选择结束。
- `prompt { requestId, text, referenceIds }` 继续从发起页面接收提交。宿主在发送前验证引用和文件，并为当前模型核对图片能力。
- `prompt_result` 继续按同一请求结算。文件错误显示文件名和原因。模型能力错误给出切换模型或移除图片的操作。

## Key Technical Decisions

- **读取发送时的内容。** 选择动作先记录文件。发送时有界读取并识别 PNG 或 JPEG，删除或替换文件后的结果可见且可重试。
- **复用附件列表与草稿版本。** 同一宿主重开页面可恢复选中的图片。页面同时追踪文字和附件的修改，匹配的成功回执才可清空。
- **以 Pi 报告的模型能力为准。** 在握手、切换会话和设置模型后的状态中取得 `input`，匹配当前会话后再提交图片。

## Risks & Open Items

| 风险 | 验证 |
| --- | --- |
| 文件被删、失效或内容变更会影响实际发送。 | 临时文件用例覆盖 MIME、大小和送出的原始字节。桌面用例删除图片后恢复并重试。 |
| 发回的回执可能早于或晚于草稿编辑。 | 属性测试生成替换、移除、宿主范围变更及匹配或过期的回执。 |
| 模型声明和请求转发不匹配。 | 真实 Pi 从文本模型切换到图片模型。回环请求记录最后一条消息及图片内容。 |
