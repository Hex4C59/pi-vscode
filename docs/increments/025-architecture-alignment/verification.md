# 目标架构对齐与依赖门禁 — 验证记录

被测版本：`0.1.13` 工作区（含本增量改动），Node `v24.22.1`，Windows x64。

## 用例

| 用例 | 覆盖 | 结果 |
| --- | --- | --- |
| `ARCH-01` 真实仓库满足依赖表和契约约定 | 门禁在真实 `src/` 上通过并打印统计 | 通过（47 个文件，155 条模块导入） |
| `ARCH-02` 越层导入被拦下，合法的类型导入不报 | `webview → host/vscode`、`session → host/pi` 报错；`import type` 到 `contracts/` 不报 | 通过 |
| `ARCH-03` 契约里的运行时导出被拦下 | `export const/function/class` 报「契约不得有运行时导出」 | 通过 |
| `DOC-01` 目标架构的目录树与 `src` 实际文件一致 | 文档 `src/` 目录树与磁盘文件双向一致；正文无 `resources/`、`piResources`、`resourcesView` | 通过 |

先红后绿：新增用例在脚本与文档改动前全部失败，红灯记录见 `test-results/025/red.log`（脚本不存在、`target.md` 仍列 `resources/resourceCatalog.ts`）。

## 回归

| 检查 | 命令 | 结果 | 证据 |
| --- | --- | --- | --- |
| 类型 + 依赖门禁 | `npm run check` | 通过，打印「依赖检查通过：47 个文件，155 条模块导入」 | `test-results/025/check.log` |
| 门禁单跑反例 | `node scripts/check-architecture.mjs --root <临时目录>` | 退出码 1，逐条列出越层导入与契约运行时导出 | `tests/integration/architecture.test.ts` 的 `ARCH-02`/`ARCH-03` |
| 集成 + 属性 | `npx vitest run --project integration --project property --exclude tests/integration/permissionPi.test.ts` | 56 个文件通过、1 跳过；195 用例通过、2 跳过 | `test-results/025/test.log` |
| 属性单跑 | `npm run test:property` | 通过 | `test-results/025/property.log` |
| lint | `npm run lint` | 0 warning | `test-results/025/lint.log` |
| 排版 | `npm run format:check` | 全部文件符合 Prettier | `test-results/025/format.log` |
| 文档结构 | `bash scripts/check-docs.sh` | 打印「文档结构校验通过」 | `test-results/025/docs.log` |
| 桌面证据 | `npm run test:e2e -- --record-none` | 记录 `result: "none"`、`cases: []`，本轮无行为变更 | `test-results/e2e/2026-11-30T11-30-16.749Z-2D5rZT/verification.json`（`test-results/025/e2e.log`） |
| 架构图 | 目视核对 `target.png`、`system-overview.png` | 标签与文档口径一致，无溢出，箭头方向正确 | 两张 PNG 已由对应 `.drawio` 重导 |

## 既有失败（与本增量无关）

`tests/integration/permissionPi.test.ts` 的 `PERMISSION-07`、`PERMISSION-08` 失败：`Error: Pi 没有提供模型 fixture/reasoning。`。用 `git stash` 暂存本增量对 `src/`、`tests/` 的全部改动后复现同样的失败集合，说明问题来自本机 Pi 的模型目录未包含测试夹具里的 `fixture/reasoning`。本增量未改 `session/chatSession.ts`、`host/pi/piAgent.ts`、`host/pi/piLauncher.ts`。详见 `test-results/025/pre-existing.log`。

## 未跑的桌面用例

本轮不改用户路径（只动文档、依赖方向与模块归属），因此不跑 `E2E-03`、`E2E-12`。若评审要求确认插件端口重构无回归，可加跑：

```bash
npm run test:e2e -- -t 'E2E-12'
npm run test:e2e -- -t 'E2E-03'
```
