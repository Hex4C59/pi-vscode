# 对话侧栏重设计 — 技术方案

## Technical Context

React 组件使用 VS Code 提供的主题变量。视觉参照取自 `origin/master` 保存的 Claude Code 空态和 Codex 添加菜单。

## Constitution Check

先验证输入区的结构，再通过独立安装的 VSIX 查看真实布局和用户操作。图标来自仓库保存的 Lucide 素材，附带原始许可。

## Architecture & Module Breakdown

会话栏负责导航。记录区独立滚动。输入框包含原生弹出菜单、附件、权限和发送控件。设置页使用同一套字体、边距和主题色。

## Data Model（如适用）

草稿、附件与待投递消息继续由侧栏已有状态管理。

## API / Interface Contracts（如适用）

菜单项调用现有的宿主消息。弹出层使用浏览器原生 popover 的键盘、焦点和外部点击行为。

## Key Technical Decisions

标题与图标排列在同一行，长会话名可在悬停时查看。会话 ID 放入标题提示。输入区整体固定在记录下方，超长内容在各自区域滚动。

## Risks & Open Items

窄栏、打开的菜单和长内容需要在真实 webview 中核对。
