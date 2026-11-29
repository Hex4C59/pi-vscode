# Pi 插件设置 — 技术方案

## Technical Context

- 扩展宿主使用 `@earendil-works/pi-coding-agent` 1.6 的 `DefaultPackageManager`、`SettingsManager` 和 `getAgentDir`，依赖已经随 VS Code 扩展打包。
- 侧栏双向消息定义在 `src/contracts/sidebar.ts`，宿主边界在 `src/host/vscode/chatBridge.ts`，页面入口在 `src/webview/chatApp.tsx`。
- 当前设置页位于 `src/webview/settingsView.tsx`，模型与档位的真实修改入口还包括输入区 `src/webview/modelPicker.tsx`。
- VS Code 清单声明不支持未信任工作区，因此已激活的工作区可以作为 Pi 项目级配置写入边界。

## Constitution Check

- 外部边界校验：宿主校验请求标识、来源、作用域和包身份；Pi SDK、文件系统和网络错误统一转换为页面错误文本。
- 内部类型直连：插件服务返回稳定投影，React 组件不重复解析 Pi 设置文件或 CLI 文本。
- TDD：先为插件服务、宿主消息和设置组件写失败用例，再实现生产代码；现有模型设置集成与属性测试继续验证输入区入口。
- 文档与验证：本增量按模板生成 `spec`、`plan`、`tasks`，最终补验收记录并运行文档检查。

## Architecture & Module Breakdown

新增宿主插件包服务，使用 Pi SDK 读取同一 `agentDir` 与当前工作区下的实际包配置，并串行执行安装、移除和更新。Pi SDK 是 ESM，扩展宿主不直接加载它，服务把每次操作交给随包构建的 `piPluginsWorker.mjs` 子进程执行。`chatBridge` 只负责校验 Webview 消息、调用服务和把请求对应的结果送回当前绑定。

Webview 为插件清单维护独立的加载与操作状态，不复用会话模型设置请求。设置页渲染来源输入、作用域选择、刷新/更新工具栏和全宽插件行；输入区 `ModelPicker` 继续使用原有 `read_settings`、`set_model`、`set_thinking_level` 契约。

## Data Model（如适用）

- `SidebarPluginPackage`：`source`、`scope`、可选 `installedPath`、`filtered`。
- `SidebarPluginsSnapshot`：`packages`、`workspaceAvailable`。
- 页面状态：最近一次成功清单、当前请求标识、当前操作和错误；失败不清空成功清单。
- 包身份由 `source + scope` 组成，移除必须原样提交两者。

## API / Interface Contracts（如适用）

- 页面 → 宿主：`read_plugins`、`install_plugin`、`remove_plugin`、`update_plugins`，都带非空 `requestId`；安装带非空 `source` 与 `scope`；移除带清单中的 `source` 与 `scope`。
- 宿主 → 页面：`plugins_result` 带同一 `requestId`。成功返回完整 `SidebarPluginSnapshot`，失败返回错误文本。
- 宿主插件服务：`read()`、`install(source, scope)`、`remove(source, scope)`、`update()`；变更成功后重新读取清单。

## Key Technical Decisions

- **决策**：直接使用 Pi SDK 的 `DefaultPackageManager`，不解析 `pi list` 文本。
  **理由**：SDK 返回结构化作用域和安装路径，并与 Pi CLI 使用同一设置与安装逻辑。
  **放弃的替代方案及原因**：子进程执行 CLI 会依赖面向人的输出格式，错误和进度也更难稳定关联到页面请求。
- **决策**：本轮不提供“启用/禁用整包”开关。
  **理由**：Pi 的 `filtered` 是包内资源过滤，不等价于整包布尔开关；伪造开关会覆盖用户已有过滤规则。
  **放弃的替代方案及原因**：master 的独立本地路径清单与当前 Pi 原生包配置并存会产生两个事实来源。
- **决策**：插件操作与会话设置使用独立消息和页面状态。
  **理由**：插件操作不属于当前 Pi 会话，不能被会话切换或模型候选回执覆盖。
- **决策**：变更不自动重启 Pi。
  **理由**：安装或更新的第三方代码不应打断正在运行的会话；界面明确提示下次启动生效。
- **决策**：移除本地来源前先还原成作用域基准目录下的绝对路径。
  **理由**：Pi 把项目级本地来源相对 `.pi` 保存、用户级相对 `agentDir` 保存，但移除时按当前项目解析；直接把设置里的相对来源传回去会匹配失败。npm 与 git 来源保持原样。
  **放弃的替代方案及原因**：修改 Pi SDK 或依赖其内部匹配函数会扩大升级耦合，问题放在 worker 边界处理。

## Risks & Open Items

- npm 与 git 安装、更新可能耗时且依赖网络；服务串行化操作，页面在完成前禁用其他插件动作。
- 项目级设置写入依赖 VS Code 工作区信任；本扩展不在未信任工作区激活，无工作区时只允许用户级安装。
- Pi SDK 是外部边界，升级依赖后需要通过服务集成测试重新核对结构化清单与持久化行为。
