# 独立会话的首条消息 — 技术方案

## Technical Context
Pi 1.6.0 在同一进程中重建扩展实例。分项计时将资源重载中的网络等待定位到个人 `copilot-auto` 插件的异步工厂。Windows 沙盒还会在这之后选取后端、验证隔离环境并启动一次测试 shell。

## Constitution Check
以插件的真实加载入口测试目录命中和失效。使用同一个本地模型验证新的会话身份、第一条消息和早到的工具调用。

## Architecture & Module Breakdown
侧栏在 RPC 环境中开启并行预检。个人沙盒插件在新会话启动时建立该会话独有的检查任务，工具回调和直接 shell 操作都等待该任务。个人 Copilot Auto 插件在进程内保留最近取得的模型目录，并在新会话中重新注册 provider。

## Data Model（如适用）
目录记录含模型描述、API 地址、身份摘要和有效期。每个沙盒会话拥有独立的后端、策略、取消信号和探测结果。

## API / Interface Contracts（如适用）
`PI_VSCODE_SESSION_PREFLIGHT=1` 仅由侧栏 RPC 启动器设置。并行初始化还要求插件收到 RPC 模式下原因是 `new` 的会话事件。

## Key Technical Decisions
目录复用上限为五分钟，主动刷新立即联网更新。工具在自检成功后才开始执行，仍按当前权限和模式接受审批。

## Risks & Open Items
首次取目录、令牌变化、过期会产生额外等待。首条模型请求与实际工具执行的计时见[安装版验收](verification.md)。
