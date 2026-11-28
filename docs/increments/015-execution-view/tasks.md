# 侧栏执行记录 — 任务清单

## Phase 1: Setup

**Wave 1**

- [x] **T001** 记录单步、连续四步和最终回复的验收路径 · `docs/increments/015-execution-view/spec.md`

## Phase 2: Foundational

**Wave 1**

- [x] **T002** 生成混合工具、文字、通知和错误的记录，验证分组可还原原序列 · `tests/property/executionSteps.test.ts`

**Wave 2**

- [x] **T003** 按相邻关系分组，按工具参数生成动作标题 · `src/webview/transcript/executionSteps.ts`

## Phase 3: 跟踪当前动作与展开排查（P1）

### Tests（如适用）

**Wave 1**

- [x] **T004** [P] [US1] 在旧视图复现缺少分组和当前动作的情况，断言失败数与通知位置 · `tests/integration/executionView.test.ts`
- [x] **T005** [P] [US2] 从选择器恢复历史，在窄栏展开并逐步核对命令、路径和原文 · `tests/e2e/executionView.test.ts`

### Implementation

**Wave 2**

- [x] **T006** [US1] 显示单步动作、多步摘要与当前步骤，保留每步原始输入输出 · `src/webview/transcript/executionGroup.tsx`
- [x] **T007** [US2] 将执行组接入聊天记录并适配窄栏 · `src/webview/transcript/transcriptView.tsx`、`media/chat.css`

**Checkpoint**：`EXEC-01/02` 核对收起摘要与当前动作，`EXEC-P01` 验证顺序，`E2E-31` 核对历史恢复后的展开操作。

## Final Phase: Polish

- [x] **T008** 更新使用说明和桌面用户路径 · `README.md`、`docs/verification/feature-map.md`
- [x] **T009** 记录新旧包、测试范围、截图和验收变更 · `docs/increments/015-execution-view/verification.md`
- [x] **T010** 核对验收变更、ENIAC 安装内容与交付版本，更新增量状态 · `docs/increments/README.md`

## AC 覆盖自检

| AC | 覆盖任务 |
| :--- | :--- |
| AC-01 | T002、T003、T004 |
| AC-02 | T004、T005、T006 |
| AC-03 | T005、T006、T007 |
| AC-04 | T001、T005、T007、T009 |
