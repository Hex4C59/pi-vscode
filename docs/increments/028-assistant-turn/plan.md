# 多步助手回复 — 技术方案

## Technical Context
React 侧栏接收会话快照与增量。Pi SDK 负责执行工具并向模型提供结果。

## Constitution Check
复用现有 RPC 契约、工作区选择和停止动作。

## Architecture & Module Breakdown
Transcript 保留只有用量的助手记录。页面按用户消息归集用量、正文与最终元数据，依据会话阶段显示当前页脚。工具组和工具行共用标题函数。

## Data Model（如适用）
页脚索引使用本轮最后可见正文或工具的记录 ID，可由实时与历史记录重建。

## API / Interface Contracts（如适用）
RPC 子进程继承工作区 cwd，Bash 从 SHELLOPTS 加载 pipefail。

## Key Technical Decisions
模型用量按调用累加。复制内容包含本轮助手正文，工具输入输出可在对应步骤查看。

## Risks & Open Items
Pi 内置 Bash 对传给模型的输出已有行数和字节上限。第三方后端控制自身环境和结果。
