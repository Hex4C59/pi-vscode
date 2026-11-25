# 侧栏文件引用 — 任务清单

> `[P]` 表示同波次中可以独立执行的任务。

## Phase 1: Setup

**Wave 1 — 独立（不同文件）：**

- [x] **T001** 确定用户路径并登记 005 · `docs/increments/005-sidebar-file-references/spec.md`、`docs/increments/README.md`

## Phase 2: Foundational

**Wave 1 — 独立（不同文件）：**

- [x] **T002** 约定引用作用域、查询和提问回执 · `docs/increments/005-sidebar-file-references/plan.md`

## Phase 3: 用提问引用工作区文本（P1）

### Tests（如适用）

**Wave 1 — 独立（不同文件）：**

- [x] **T003** [P] [US1] 复现候选缺失、引用发送和失败重试 · `tests/e2e/fileReferences.test.ts`
- [x] **T004** [P] [US1] 检查根目录、文本限制和准备期间的会话状态 · `tests/integration/fileReferences.test.ts`
- [x] **T005** [P] [US1] 生成查询、回执和文件正文的合法组合 · `tests/property/fileReferences.test.ts`

### Implementation

**⟶ 等待 Wave 1 完成后：**

- [x] **T006** [US1] 实现工作区搜索、标识签发和发送时读盘 · `src/host/vscode/attachments.ts`、`src/host/vscode/chatView.ts`
- [x] **T007** [US1] 把查询和提交接入消息协议与当前 Pi 会话 · `src/contracts/sidebar.ts`、`src/host/vscode/chatBridge.ts`、`src/session/chatSession.ts`
- [x] **T008** [US1] 实现光标补全、可移除引用与编辑版本恢复 · `src/webview/composer.tsx`、`src/webview/chatApp.tsx`、`src/webview/sidebarState.ts`、`src/webview/useSidebar.ts`、`media/chat.css`

**Checkpoint**：`E2E-17/18` 通过。模型只收到实际提交的引用。拒绝无效文件后可以用同一草稿重试。

## Final Phase: Polish

- [x] **T009** 完善用法、代码地图、语法备忘和验收规则 · `README.md`、`ARCHITECTURE.md`、`docs/syntax-notes.md`、`docs/verification/feature-map.md`、`docs/verification/reliability-checklist.md`
- [x] **T010** 运行全量门禁、桌面和 VSIX 验收，更新增量状态 · `test-results/005-sidebar-file-references/verification.md`、`docs/increments/README.md`

## AC 覆盖自检

| AC    | 覆盖任务              |
| :---- | :-------------------- |
| AC-01 | T003、T005、T006、T008 |
| AC-02 | T003、T004、T005、T006 |
| AC-03 | T003、T004、T006、T008 |
| AC-04 | T004、T005、T007、T008 |
| AC-05 | T010                  |
