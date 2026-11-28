# 侧栏执行记录 — 技术方案

## Technical Context

既有代码库用 React 渲染 Webview。`TranscriptView` 接收按时间排列的 `SidebarEntry[]`，工具条目含 ID、工具名、状态以及输入和输出的文本预览。实时记录和从 Pi 历史恢复的记录共用这一入口。本次新增执行分组函数和显示组件。

## Constitution Check

按 `AGENTS.md` 在 Webview 消费既有类型，仅在从外部工具输入文本提取标题时处理解析失败。先以旧视图留存红灯，再用属性测试核对分组前后的顺序与内容，用桌面侧栏验证实际展开路径。

## Architecture & Module Breakdown

`src/webview/transcript/executionSteps.ts` 扫描记录，每遇到非工具条目便结束当前组，并从工具参数提取命令或路径。`src/webview/transcript/transcriptView.tsx` 按原顺序交替渲染文字和执行组。`src/webview/transcript/executionGroup.tsx` 从组内步骤计算摘要，用原生 `details` 和 `summary` 显示步骤与原文，窄栏样式在 `media/chat.css`。

## Data Model（如适用）

每个执行组引用一个非空的连续工具序列，以首步 ID 标识。总数取序列长度，失败数只计算 `error`，停止状态单独识别。当前动作取序列中最后一个仍在 `running` 的步骤。单步直接显示动作行，多步组首次出现时收起。

## API / Interface Contracts（如适用）

`transcriptBlocks(entries)` 接受 `SidebarEntry[]`，返回依次排列的文本条目和执行组。将结果中的组依次替换回其步骤，所得数组须与输入逐项相等。`stepTitle(step)` 返回可读动作和可用的目标文本。遇到扩展工具或截断的输入，仍可展开查看工具名和已有预览。

## Key Technical Decisions

- 在显示时按相邻关系分组。用户提问、助手说明、通知和错误形成边界，保留阅读时的上下文。
- 组的展开状态留在组件中，以首步 ID 复用组件。后续工具流式更新时，可继续查看用户已打开的步骤。
- 标题与详情分别取值。标题提炼动作和目标，详情用纯文本呈现记录里的输入、输出，保留用于排查的命令参数、换行和错误消息。

## Risks & Open Items

窄栏中的长命令和路径容易挤占状态或撑宽页面。用 280 px 的真实 Webview 核对收起、展开和失败详情，并在 400 px 留存全览。历史会话只能验证已结束的动作，正在执行的摘要由组件测试另行覆盖。
