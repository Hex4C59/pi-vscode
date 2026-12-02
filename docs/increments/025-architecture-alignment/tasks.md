# 目标架构对齐与依赖门禁 — 任务清单

> 任务行格式：`- [ ] **T###** [P?] [US#] 描述 · exact/file/path`
> `[P]` 表示与同波次其他任务独立可并行；同一文件的任务禁止同波次。

## Phase 1: Setup
**Wave 1 — 独立（不同文件）：**
- [x] **T001** [P] 写依赖门禁与文档一致性用例，先跑出红灯并留证 · `tests/integration/architecture.test.ts`、`test-results/025/red.log`

## Phase 2: Foundational
**Wave 1 — 独立（不同文件）：**
- [x] **T002** [P] 实现门禁脚本并接入 `check` · `scripts/check-architecture.mjs`、`package.json`

## Phase 3: 用户故事（P1）

### US-01 越层引用在 `npm run check` 被拦住
**Wave 1 — 独立（不同文件）：**
- [x] **T003** [P] [US1] 搬出共用运行时值，契约只留类型 · `src/shared/reference.ts`、`src/contracts/sidebar.ts`
- [x] **T004** [P] [US1] 宿主侧改从 `shared/reference` 取限额与标签 · `src/host/vscode/attachments.ts`、`diagnostics.ts`、`chatBridge.ts`

**⟶ 等待 Wave 1 完成后：**
- [x] **T005** [US1] 页面侧改从 `shared/reference` 取限额与文案 · `src/webview/chatApp.tsx`、`sidebarState.ts`、`composer.tsx`
- [x] **T006** [US1] 提取插件端口并去掉 `host/vscode` → `host/pi` · `src/session/pluginCatalog.ts`、`src/host/pi/piPlugins.ts`、`src/host/vscode/chatBridge.ts`、`chatView.ts`
- [x] **T007** [US1] 用例改从新位置取引用文案 · `tests/integration/diagnosticPicker.test.ts`

**Checkpoint**：`node scripts/check-architecture.mjs` 退出码 0；`npx vitest run --project integration tests/integration/architecture.test.ts` 四条用例通过。

### US-02 目标架构描述与代码一致
**Wave 1 — 独立（不同文件）：**
- [x] **T008** [P] [US2] 按实际文件树和不变量重写目标架构 · `docs/architecture/target.md`
- [x] **T009** [P] [US2] 同步当前架构的代码地图与验证入口 · `ARCHITECTURE.md`
- [x] **T010** [P] [US2] 增加 R-19 并更新用例位置 · `docs/verification/reliability-checklist.md`

**⟶ 等待 Wave 1 完成后：**
- [x] **T011** [US2] 更新两张架构图的标签 · `docs/architecture/target.drawio`、`docs/architecture/system-overview.drawio`
- [x] **T012** [US2] 重导 PNG 并逐张核对溢出与箭头 · `docs/architecture/target.png`、`docs/architecture/system-overview.png`

**Checkpoint**：`DOC-01` 通过；两张 PNG 目视无溢出、无穿卡片连线。

- [x] **T015** [P] [US2] 清理失效链接并新增链接门禁 · `tests/integration/docsLinks.test.ts`、`docs/increments/001-pi-extension-rpc/plan.md`、`docs/increments/002-session-core-persistence/plan.md`、`spec.md`、`docs/increments/008-image-attachments/tasks.md`、`docs/increments/009-clipboard-screenshots/tasks.md`、`docs/increments/011-tool-permissions/tasks.md`、`.agents/skills/tdd/SKILL.md`

## Final Phase: Polish
- [x] **T013** 补本增量的三份文档并更新索引 · `docs/increments/025-architecture-alignment/`、`docs/increments/README.md`
- [x] **T014** 跑全量验证并记录证据 · `test-results/025/`、`docs/increments/025-architecture-alignment/verification.md`

## AC 覆盖自检
| AC | 覆盖任务 |
| :--- | :--- |
| AC-01 | T002、T013 |
| AC-02 | T001、T002 |
| AC-03 | T003、T004、T005、T007 |
| AC-04 | T006 |
| AC-05 | T001、T008 |
| AC-06 | T011、T012 |
| AC-07 | T014 |
| AC-08 | T015 |
