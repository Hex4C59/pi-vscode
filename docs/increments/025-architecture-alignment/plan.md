# 目标架构对齐与依赖门禁 — 技术方案

## Technical Context
`src/` 现有 47 个 TypeScript 文件，分层为 `extension.ts`、`contracts/`、`shared/`、`session/`、`host/pi/`、`host/vscode/`、`webview/`。`typescript` 已是 devDependency，可以直接用来解析 AST，不需要新增依赖。测试用 Vitest，集成用例在 `tests/integration/`，桌面用例在 `tests/e2e/`。

## Constitution Check
- 不新增运行时依赖；门禁脚本只用 Node 标准库与既有的 `typescript`。
- 契约只放可序列化类型，共用运行时值放 `shared/`，这与「唯一写入方」表一致。
- 端口留在 `session/`，实现留在 `host/`，组装只在 `extension.ts`。
- 无用户可见行为变更，E2E 不新增用例。

## Architecture & Module Breakdown

| 改动 | 文件 | 职责 |
| --- | --- | --- |
| 门禁脚本 | `scripts/check-architecture.mjs` | 解析 `src/**/*.{ts,tsx}`，按模块规则检查项目内导入、外部依赖、契约运行时导出和循环引用。 |
| 门禁接入 | `package.json` | `check` 改为 `tsc -p . --noEmit && node scripts/check-architecture.mjs`。 |
| 共用运行时值 | `src/shared/reference.ts` | `maxReferences`、`maxImageBytes`、`diagnosticLabels`、`referenceLabel`。 |
| 插件端口 | `src/session/pluginCatalog.ts` | `PluginCatalog` 接口：`read`、`install`、`remove`、`update`。 |
| 端口实现 | `src/host/pi/piPlugins.ts` | `class PiPlugins implements PluginCatalog`。 |
| 边界收口 | `src/host/vscode/chatBridge.ts`、`chatView.ts` | 依赖端口类型，不再引用 `host/pi/`。 |
| 文档 | `docs/architecture/target.md`、`ARCHITECTURE.md`、`docs/verification/reliability-checklist.md` | 目录树、依赖表、验证入口与 R-19。 |
| 架构图 | `docs/architecture/target.drawio`、`system-overview.drawio` 及同名 PNG | 标签与文档口径一致。 |
| 用例 | `tests/integration/architecture.test.ts` | `ARCH-01`～`ARCH-03`、`DOC-01`。 |

## Data Model（如适用）
不需要新的持久数据。`SidebarPluginsSnapshot`、`SidebarPluginScope` 等契约类型不变，`PiPlugins` 的返回类型与契约快照保持一致。

## API / Interface Contracts（如适用）
```ts
export interface PluginCatalog {
  read(): Promise<SidebarPluginsSnapshot>;
  install(source: string, scope: SidebarPluginScope): Promise<SidebarPluginsSnapshot>;
  remove(source: string, scope: SidebarPluginScope): Promise<SidebarPluginsSnapshot>;
  update(): Promise<SidebarPluginsSnapshot>;
}
```
门禁的模块规则表就是「依赖方向」一节的机器可读版本；两者必须同时改。

## Key Technical Decisions
- **端口名用 `session/pluginCatalog.ts`，不用 `resources/`。** 实际能力是 Pi 插件包管理，`resources` 会引入一套与 Pi 术语不对应的抽象。
- **共用值放 `shared/` 而不是继续留在 `contracts/`。** 保留「webview 对契约仅 `import type`」这条规则，同时页面仍能在本地拒绝超限附件。备选方案是宿主在 `ready` 里下发限额，但会改动消息契约和多余用例，本次不做。
- **类型导入判定走 AST。** `importClause.isTypeOnly`、命名导入全部 `isTypeOnly`（含内联 `type` 前缀）、`export type ... from` 才算类型导入；默认导入或任一运行时命名导入即算运行时导入。正则判断会被多行导入和内联前缀骗过。
- **相对路径解析不到就报错。** 写错的路径既不是项目内导入也不是外部包，放过一次就会长期漏检。
- **门禁只扫 `src/`。** 测试要跨层组装替身，扫测试会产生大量噪声。
- **`target.md` 保留旧锚点标题。** 历史增量大量引用 `#依赖方向`、`#迁移与验收` 等锚点，改名会造成死链。
- **图只改文字，不改布局边。** 先改标签，再按实际溢出调整卡片宽度和字号，避免连线和入口错位。

## Risks & Open Items
- 门禁规则表与「依赖方向」表是两份内容，可能再次漂移。用 `DOC-01` 锁住文件树，规则表只能靠评审对齐。
- PNG 导出依赖本机 Chrome 与 draw.io viewer。沙箱内无法创建 Chrome profile，导出要在正常权限下执行；导出后必须逐张目视核对标签是否溢出。
- `target.md` 的「未覆盖能力」表按当前源码判断，Pi 升级后需要重新核对。
