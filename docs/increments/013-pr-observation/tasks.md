# PR 自动检查 — 任务清单

## Phase 1: Setup

- [x] **T001** 登记 013 的目标和观察范围 · `docs/increments/013-pr-observation/spec.md`

## Phase 2: Foundational

- [x] **T002** 确定触发事件、候选版本与作业边界 · `docs/increments/013-pr-observation/plan.md`

## Phase 3: 在 PR 中检查候选提交（P1）

### Tests（如适用）

- [x] **T003** [US1] 验证 PR 入口及成功、失败、缺失结果的摘要 · `tests/integration/prObservation.test.ts`

### Implementation

- [x] **T004** [US1] 连接独立检查作业，并生成运行摘要 · `.github/workflows/pr-observe.yml`、`.github/workflows/npm-check.yml`

## Final Phase: Polish

- [x] **T005** 记录查看方法、本地验证与远端试运行步骤 · `docs/verification/ci-gate.md`、`docs/increments/013-pr-observation/verification.md`

## AC 覆盖自检

| AC | 覆盖任务 |
| :--- | :--- |
| AC-01 | T003、T004 |
| AC-02 | T003、T004、T005 |
| AC-03 | T003、T004 |
