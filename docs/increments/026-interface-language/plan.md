# 界面语言技术方案

## Technical Context
沿用 VS Code 配置、React 侧栏与类型化消息通道。

## Constitution Check
配置读取与页面消息在外部边界验证，沿用现有构建与测试入口。

## Architecture & Module Breakdown
共享词典按消息选择译文。宿主从用户配置读取语言，在加载和配置变化时同步页面。

## Data Model（如适用）
`pi.language` 的默认值为 `zh-CN`，另一个选项为 `en`。

## API / Interface Contracts（如适用）
页面请求写入语言，宿主配置事件通知当前生效值。

## Key Technical Decisions
用户配置是持久化来源，页面收到语言变化时原地重绘。

## Risks & Open Items
按消息键处理自有文案与占位符，保留外部内容。桌面测试核对重载与中文回切。
