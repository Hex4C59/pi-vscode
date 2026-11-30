# 回复里的代码片段 — 技术方案

## Technical Context
现有 Marked 识别围栏，DOMPurify 净化回复，React Webview 渲染。新增构建依赖 highlight.js，在本地包中提供语言规则。

## Constitution Check
净化后的 Markdown 结构决定显示哪些节点。代码区域单独处理标记，复制只取当前围栏的文本。前端以随包脚本和样式应用配色。

## Architecture & Module Breakdown
回复渲染器从 Marked 获取代码语言和文本，代码组件管理高亮、展开和复制。使用 VS Code 的编辑器字体、背景和边框，按工作台的主题类型配色。

## Data Model（如适用）
每个片段以语言标记和正文为输入。展开状态、复制反馈留在组件内。

## API / Interface Contracts（如适用）
用户点击复制后，Webview 通过 `copy_code` 把完整片段交给宿主。宿主调用 `vscode.env.clipboard.writeText`，`copy_code_result` 按请求 ID 返回写入结果，按钮据此提示成功或失败。

## Key Technical Decisions
按语法块识别代码，在本地对常用语言着色。行数较多时先显示开头，用户可以展开全文。参考 VS Code Chat 只读代码编辑器和代码工具栏的外观。[上游组件](https://github.com/microsoft/vscode/blob/5000a7de31ff272c3aed670cf8078d6434cb3996/src/vs/workbench/contrib/chat/browser/widget/chatContentParts/codeBlockPart.ts#L187) · [工具栏与边框样式](https://github.com/microsoft/vscode/blob/5000a7de31ff272c3aed670cf8078d6434cb3996/src/vs/workbench/contrib/chat/browser/widget/chatContentParts/media/codeBlockPart.css#L11)

## Risks & Open Items
流式到达的片段或未知语言也应显示原文。限制着色的文本大小，对较大片段保留展开与完整复制。
