# 输入框斜杠命令补全 — 任务清单

## Phase 1: Setup

**Wave 1 — 独立（不同文件）**

- [x] **T001** 登记 007 的用户路径与验收 · `docs/increments/007-slash-command-completion/spec.md`

## Phase 2: Foundational

**Wave 1 — 独立（不同文件）**

- [x] **T002** 确定候选来源、查询范围与回执约定 · `docs/increments/007-slash-command-completion/plan.md`

## Phase 3: 在输入框补全命令（P1）

### Tests（如适用）

**Wave 1 — 独立（不同文件）**

- [x] **T003** 验证当前连接的候选、筛选和私有回执 · `tests/integration/commandCompletion.test.ts`
- [x] **T004** 生成合法光标、命令参数和候选回执顺序 · `tests/property/commandCompletion.test.ts`
- [x] **T005** 在真实 Pi 中验证补全、提交和项目信任，保留红灯证据 · `tests/e2e/commandCompletion.test.ts`

### Implementation

**⟶ 等待 Wave 1 完成后**

- [x] **T006** 交付当前会话的命令候选 · `src/session/chatSession.ts`、`src/host/vscode/chatBridge.ts`、`src/contracts/sidebar.ts`
- [x] **T007** 接入输入查询、选择与光标恢复 · `src/webview/commandQuery.ts`、`src/webview/sidebarState.ts`、`src/webview/chatApp.tsx`、`src/webview/composer.tsx`、`media/chat.css`

**Checkpoint** 在输入框通过描述找到扩展命令，Enter 补全，再提交并成功应答 Pi 对话框。

## Final Phase: Polish

- [x] **T008** 更新用户说明与验收地图，跑静态、集成、属性和桌面回归 · `README.md`、`ARCHITECTURE.md`、`docs/verification/feature-map.md`、`docs/verification/reliability-checklist.md`
- [x] **T009** 验证干净 VSIX 并登记结果 · `test-results/007-slash-command-completion/verification.md`、`docs/increments/README.md`

## AC 覆盖自检

| AC | 覆盖任务 |
| --- | --- |
| AC-01 | T003、T005、T006、T007 |
| AC-02 | T004、T005、T007 |
| AC-03 | T003、T004、T005、T007 |
| AC-04 | T008、T009 |
