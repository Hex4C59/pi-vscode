# Pi for VS Code 当前架构

后续重构的分层、模块接口和验收标准见[目标架构](docs/architecture/target.md)。

## 系统概览

VS Code 辅助侧栏通过消息与扩展宿主通信。宿主通过 JSONL RPC 连接随包分发的 Pi 子进程，由 Pi 调用模型和执行工具。

[![系统架构图](docs/architecture/system-overview.png)](docs/architecture/system-overview.png)

[可编辑的 draw.io 源文件](docs/architecture/system-overview.drawio)

## 代码地图

宿主的依赖方向是 `extension.ts` → `chatView.ts` → `agentClient.ts` → `session/agentPort.ts`。`host/pi/piAgent.ts` 实现这个端口，内部用 `host/pi/piRpc.ts` 收发 RPC；`host/pi/piLauncher.ts` 给 RPC 和原生终端同一份 Node、CLI 与环境。构建分别打包宿主和 Webview。 [扩展清单](package.json) · [构建配置](scripts/esbuild.mjs)

| 入口 | 职责 |
| --- | --- |
| [src/extension.ts](src/extension.ts) | 选择第一个工作区文件夹，组装启动器、RPC 端口和终端回调，注册侧栏和打开命令。 |
| [src/chatView.ts](src/chatView.ts) | 加载 Webview，转发页面与宿主之间的消息，接入编辑器选区、模型选择和扩展命令选择器。 |
| [src/agentClient.ts](src/agentClient.ts) | 管理会话与轮次，把端口事件转换为侧栏记录和状态，管待答提示、扩展命令和错误条目。 |
| [src/session/agentPort.ts](src/session/agentPort.ts) | 单次连接的接口：状态、命令、模型、提问、停止、新会话、对话框应答和释放。 |
| [src/host/pi/piAgent.ts](src/host/pi/piAgent.ts) | 实现 `AgentPort`，把 Pi 命令和事件映射成端口数据和事件。 |
| [src/host/pi/piRpc.ts](src/host/pi/piRpc.ts) | 管理 Pi 子进程，按 LF 分帧、按请求 ID 和命令名匹配响应，单独回应扩展弹窗。 |
| [src/host/pi/piLauncher.ts](src/host/pi/piLauncher.ts) | 按随包清单定位 CLI，从宿主 PATH 解析 Node，产出 RPC 与终端共用的启动参数。 |
| [src/host/vscode/piTerminal.ts](src/host/vscode/piTerminal.ts) | 用同一份启动参数打开原生 Pi 终端，并登记释放。 |
| [src/protocol.ts](src/protocol.ts) | 定义宿主与 Webview 共用的消息类型。 |
| [src/webview.ts](src/webview.ts) | 处理侧栏输入，渲染 Markdown 回复、工具卡片和待答提示。 [侧栏样式](media/chat.css) |

## 状态归属

- **Pi 子进程**持有模型上下文。当前以 `--no-session` 启动，窗口重载后建立新会话。项目扩展由 Pi 按项目信任决定是否加载，命令列表和待答提示都从 Pi 的 RPC 取。
- **扩展宿主**在 `AgentClient` 中维护侧栏记录、会话阶段、待答对话框和命令选择结果。重开侧栏时，页面从宿主快照恢复记录和状态。
- **Webview**通过 VS Code 的 `setState()` 保存草稿，页面重建时用 `getState()` 读取。

## 验证入口

- 侧栏操作步骤和预期结果见[功能地图](docs/verification/feature-map.md)。
- 按改动范围选择回归用例见[可靠性清单](docs/verification/reliability-checklist.md)。
- 测试命令和运行环境见 [README 开发验证](README.md#开发验证)。
