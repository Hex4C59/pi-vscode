# 编辑器选区引用 — 任务清单

## Phase 1: Setup

**Wave 1 — 独立（不同文件）：**

- [x] **T001** 登记 006 的用户路径、验收和工作区范围 · `docs/increments/006-editor-selection-references/spec.md`

## Phase 2: Foundational

**Wave 1 — 独立（不同文件）：**

- [x] **T002** 确定引用消息、快照和草稿版本的约定 · `docs/increments/006-editor-selection-references/plan.md`

## Phase 3: 引用选区与文件（P1）

### Tests（如适用）

**Wave 1 — 独立（不同文件）：**

- [x] **T003** 验证宿主捕获、跳转与范围错误 · `tests/integration/selectionReferences.test.ts`
- [x] **T004** 生成混合引用验证行号、正文、顺序和回执 · `tests/property/selectionReferences.test.ts`
- [x] **T005** 在 005 基线上验证新增桌面用例红灯并保留报告 · `tests/e2e/selectionReferences.test.ts`、`tests/e2e/sidebar.test.ts`

### Implementation

**⟶ 等待 Wave 1 完成后：**

- [x] **T006** 捕获选区，签发引用并由宿主跳转到范围 · `src/host/vscode/selection.ts`、`src/host/vscode/attachments.ts`、`src/host/vscode/chatView.ts`、`src/host/vscode/chatBridge.ts`
- [x] **T007** 统一引用列表、提交和移除，保存和验证草稿版本 · `src/contracts/sidebar.ts`、`src/webview/sidebarState.ts`、`src/webview/chatApp.tsx`、`src/webview/composer.tsx`、`src/webview/useSidebar.ts`

**Checkpoint**：从真实编辑器添加未保存的多行选区，在侧栏跳转并与 `@` 文件一起发送。回环模型记录包含两个来源的正确内容。

## Final Phase: Polish

- [x] **T008** 更新说明与验收地图，跑静态、集成、属性和桌面回归 · `README.md`、`ARCHITECTURE.md`、`docs/verification/feature-map.md`、`docs/verification/reliability-checklist.md`
- [x] **T009** 打包并复验干净 VSIX，登记结果和证据 · `test-results/006-editor-selection-references/verification.md`、`docs/increments/README.md`

## AC 覆盖自检

| AC    | 覆盖任务                       |
| :---- | :----------------------------- |
| AC-01 | T003、T004、T005、T006、T007   |
| AC-02 | T003、T004、T005、T006、T007   |
| AC-03 | T003、T004、T005、T006、T007   |
| AC-04 | T005、T008、T009               |
