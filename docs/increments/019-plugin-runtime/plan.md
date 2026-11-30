# 应用 Pi 插件并显示插件输出 — 技术方案

## Technical Context
沿用 Pi 子进程的 RPC、宿主会话和 React 侧栏。

## Constitution Check
宿主核对空闲状态，Webview 用 React 文本节点呈现插件输出，属性测试检查状态更新的顺序。

## Architecture & Module Breakdown
包管理成功后由宿主标记待应用。设置页发出请求，ChatSession 重连并读取命令。状态和文本组件由会话保留，随现有快照送到新挂载的侧栏。

## Data Model（如适用）
状态与组件分别按键覆盖。组件包含文本行与输入区上方或下方的位置。

## API / Interface Contracts（如适用）
`apply_plugins` 和 `plugins_applied` 按请求 ID 对应。RPC 的 `setStatus` 和 `setWidget` 只有显示效果。

## Key Technical Decisions
复用权限切换的进程释放与会话接续流程，显式应用时重新查询 Pi 发现的扩展命令。

## Risks & Open Items
启动失败或会话身份变化时报告错误；重连期间再次改包保留待应用提示。
