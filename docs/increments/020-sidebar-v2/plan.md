# Pi 侧栏 V2 技术方案

## Technical Context
VSCodium Webview 使用 React，宿主连接项目真实 Pi。

## Constitution Check
保留宿主消息校验、会话空闲约束和原有工具审批流程。

## Architecture & Module Breakdown
顶栏管理会话入口，记录区负责滚动与历史，输入区负责草稿、附件、模型和队列。辅助页面共享会话快照。

## Data Model（如适用）
改名提交会话 ID 和新名称。宿主在提交前匹配当前会话，Pi 回执驱动标题更新。

## API / Interface Contracts（如适用）
`rename_session` 携带 `sessionId` 和 `name`。

## Key Technical Decisions
侧栏跟随工作台深浅主题。设置、运行详情和独立终端从更多菜单进入。

## Risks & Open Items
安装版核对焦点、窄栏布局和模型及改名回执。
