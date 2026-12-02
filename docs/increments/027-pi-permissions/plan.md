# Pi 权限插件接入

## Technical Context
现有 Pi RPC 提供 get_commands、prompt、setStatus 和 select。

## Constitution Check
Pi 执行权限规则，宿主守住连接生命周期，页面只发出打开或应答请求。

## Architecture & Module Breakdown
会话发现扩展命令，侧栏显示按钮，Pi 通过已有对话框通道交互。

## Data Model（如适用）
入口可用性随连接重建。当前状态来自插件的 permissions 状态文本。

## API / Interface Contracts（如适用）
open_permissions 在空闲会话执行 /permissions。模式字符串来自插件。

## Key Technical Decisions
沿用 Pi 的模式选择与审批。旧工作区中的权限偏好停止读取，可随扩展工作区状态一起清理。

## Risks & Open Items
卸载插件后工具使用该 Pi 环境自身的规则。自定义 Diff 预览仅由请求该预览的插件触发。
