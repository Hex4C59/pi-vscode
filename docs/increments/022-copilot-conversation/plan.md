# 与参考截图对齐的 Pi 对话界面 — 技术方案

## Technical Context
用户截图中的会话面板从 x=34 开始。取样得到聊天背景 `#21252b`、提问 `#282e36`、代码 `#282c34`、输入框 `#1d1f23`。工作台的侧栏、提问气泡、编辑器和输入主题色分别对应这四层。输入框和底栏的间距也参考 [VS Code Chat 输入区](https://github.com/microsoft/vscode/blob/5000a7de31ff272c3aed670cf8078d6434cb3996/src/vs/workbench/contrib/chat/browser/widget/media/chat.css#L1317) 与[辅助工具栏](https://github.com/microsoft/vscode/blob/5000a7de31ff272c3aed670cf8078d6434cb3996/src/vs/workbench/contrib/chat/browser/widget/media/chat.css#L2068)。

## Constitution Check
用真实会话与安装版先复现差异。控件使用现有焦点、权限判断和消息分发，时间与模型取自 Pi。

## Architecture & Module Breakdown
SessionPicker 绘制面包屑，TranscriptView 负责分隔线、气泡和回复操作。代码工具栏悬在代码表面。Composer 内原有菜单继续负责上下文和模型选择，输入框下的辅助栏承接会话操作。宿主从实时事件和持久历史中提取消息元数据。

## Data Model（如适用）
消息的可选时间戳为毫秒，助手标记保存本条消息的模型。视图仅格式化已提供的数据，空值保留为空。

## API / Interface Contracts（如适用）
开始新会话和复制操作复用原有宿主能力。复制整条回复使用这条回复的原始 Markdown 文本，复制代码使用围栏中的原文。

## Key Technical Decisions
以截图相对于面板边界的距离验收。工作台主题提供颜色和字体，布局随侧栏宽度调整。完整保留输入菜单、权限和插件扩展点。

## Risks & Open Items
真实桌面的标题栏和主题字体受工作台配置影响。用宽栏主题截图核对参考布局，再用浅色、高对比和窄栏检查几何尺寸、操作可达性和文本溢出。
