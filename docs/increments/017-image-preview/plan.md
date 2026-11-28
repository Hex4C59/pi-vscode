# 图片附件预览卡片 — 技术方案

## Technical Context

- 输入区在 `src/webview/composer.tsx` 渲染 `#references`，草稿、引用和预览相关状态在 `src/webview/sidebarState.ts`。
- 宿主在 `src/host/vscode/attachments.ts` 保存引用、图片路径和粘贴时的截图字节；`src/host/vscode/chatBridge.ts` 校验页面消息并把结果送回发起页面。
- 两端共用消息类型在 `src/contracts/sidebar.ts`，页面内容安全策略在 `src/host/vscode/chatHtml.ts`。

## Constitution Check

- 外部边界：页面消息在 `chatBridge` 校验标识；图片读取继续沿用 `attachments` 的大小、文件头和链接校验。
- 内部不做重复防御：预览结果由 reducer 只接收带 `preview` 且引用仍存在的消息。
- 验证：集成用例覆盖预览内容、重新读取和错误；桌面用例检查缩略图实际加载；属性用例继续覆盖乱序回执与引用清理。

## Architecture & Module Breakdown

输入区按引用类型分支：图片渲染缩略图卡片，文件、选区和诊断保持原有标签与展开内容。页面收到 `image_preview_result` 后把 data URL 放进 `SidebarState.imagePreviews`，卡片用 `<img>` 显示。预览不写入 `setState` 保存的草稿数据；页面重建后 `ChatApp` 发现某张图片缺少预览，再按引用标识请求一次。

宿主侧新增 `Attachments.imagePreview(id)`：剪贴板图片直接用保存的快照，文件图片重新读取磁盘内容并校验文件头与大小。`chatBridge` 不把预览请求转给会话，失败时只回错误。

## Data Model（如适用）

- `SidebarState.imagePreviews: Record<string, string>`：页面内存中的引用标识到 data URL 的映射，不随草稿保存。
- `SidebarImageReference` 仍只有 `id` 和 `name`，不携带图片数据，避免保存状态变大。
- 预览结果只带引用标识，不参与草稿版本与请求 ID 的匹配。

## API / Interface Contracts（如适用）

- 页面 → 宿主：`{ type: "image_preview"; id }`。
- 宿主 → 页面：`{ type: "image_preview_result"; id; preview?; error? }`。
- 宿主只响应当前实例签发过的标识；预览失败只返回 `error`，不修改引用，也不影响发送路径。

## Key Technical Decisions

- 用请求/回执而不是把 data URL 放进引用：页面每次草稿变化都会调用 `setState` 保存引用，携带大字符串会拖慢输入。
- 宿主导出 data URL，而不是用 `asWebviewUri`：工作区图片不在 Webview 的 `localResourceRoots` 内，无法直接显示。
- 文件图片每次预览都重新读取，与发送时读取当前磁盘内容的规则一致；剪贴板图片用粘贴快照，与最终发送的字节一致。
- 卡片宽度固定，展开时在输入区内放大；展开状态是输入区的局部状态，不进入契约。
- 内容安全策略只为图片来源增加 `data:`。

## Risks & Open Items

- 接近 5 MiB 的图片会生成约 6.7 MB 的 data URL，只在添加和页面重开时传输一次；输入区不保存它。
- 预览生成后文件被修改或删除时，卡片保留旧图或占位，发送仍按现有逻辑报错。
- 当前执行环境无法运行命令，类型、lint、格式和测试结果待补，见[验收记录](verification.md)。
