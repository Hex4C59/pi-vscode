# 目标架构对齐与依赖门禁

## Problem
[目标架构](../../architecture/target.md)的分层、状态归属和时序规则仍然成立，但描述里的文件树和界面细节落后于 0.1.13 的代码：插件安装写成 `pi install` CLI，目录树缺 `piPlugins.ts`、`diagnostics.ts`、`modelPicker.tsx` 等文件，还虚构了一层 `resources/`。这些过时描述掩盖了两处真实漂移：`host/vscode/` 直接引用 `host/pi/piPlugins.ts` 的类型，`webview/` 运行时导入 `contracts/sidebar.ts` 的常量。依赖方向此前只有文档约定，没有自动检查，因此每加一个增量都可能再偏一次。

## Scope
- `docs/architecture/target.md` 的内容瘦身：只留分层、依赖方向、状态归属、时序不变量，界面细节交给 `ARCHITECTURE.md` 与功能地图。
- 新增 `scripts/check-architecture.mjs`，接入 `npm run check`。
- 把 `maxReferences`、`maxImageBytes`、`diagnosticLabels`、`referenceLabel` 从契约搬到 `src/shared/reference.ts`。
- 把插件包管理抽成 `src/session/pluginCatalog.ts` 的端口，由 `host/pi/piPlugins.ts` 实现。
- 两张架构图与 PNG 的标签同步。
- 不含用户可见行为变更，不改侧栏控件、消息收发或 Pi 启动参数。
- 清理历史增量和技能文档里指向已删文件的失效链接，并增加链接门禁。

## Acceptance Criteria
- AC-01 `npm run check` 在类型检查之后运行依赖门禁；真实仓库通过时打印「依赖检查通过：<文件数> 个文件，<导入数> 条模块导入」，违规时逐条给出 `来源 → 目标 (原因)` 并以非零状态退出。
- AC-02 门禁覆盖 `extension.ts`、`session/`、`shared/`、`contracts/`、`host/pi/`、`host/vscode/`、`webview/` 七个模块的允许方向；`contracts/` 的相对导入必须 `import type`，且不得有运行时导出；项目内导入图不得有循环。
- AC-03 `src/contracts/` 不再有运行时导出；`webview/` 对契约只用 `import type`，共用值改从 `src/shared/reference.ts` 取；限额与错误文案保持原值。
- AC-04 `host/vscode/` 不再引用 `host/pi/`：`chatBridge` 与 `chatView` 依赖 `PluginCatalog` 端口，`PiPlugins` 实现该端口，组装仍留在 `extension.ts`。
- AC-05 `docs/architecture/target.md` 的目录树与 `src/` 实际文件一一对应，正文不再出现 `resources/`、`piResources`、`resourcesView`；历史增量引用的锚点标题全部保留。
- AC-06 两张架构图的标签与文档口径一致，PNG 与 `.drawio` 同步更新，无标签溢出。
- AC-07 `npm test`、`npm run lint`、`npm run format:check`、`npm run test:property`、`bash scripts/check-docs.sh` 全部通过。
- AC-08 仓库内所有 Markdown 的相对链接都指向存在的文件和标题；指向 `src/agentClient.ts` 等已删文件、以及 `test-results/` 里未入库报告的失效链接全部清掉，并由 `DOC-02` 持續检查。

## User Stories（可选）
- US-01 作为维护者，新增一个增量时 `npm run check` 就会拦住越层引用，不必靠评审记规则。
- US-02 作为评审者，打开 `target.md` 看到的是当前代码的文件树和不变量，而不是已废弃的 CLI 设想。

## Open Questions
无。`resources/` 命名已按实际能力定为 `session/pluginCatalog.ts`，理由见 plan。
