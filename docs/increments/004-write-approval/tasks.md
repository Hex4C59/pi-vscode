# 写入前 Diff 与审批 — 任务清单

> [需求契约](spec.md) · [技术方案](plan.md)

## Phase 1: Setup

**Wave 1 — 固定 003 基线**

- [x] **T001** 审查并提交 003，保存门禁与桌面结果 · `test-results/003-react-sidebar/review-gates.log`

## Phase 2: Foundational

**Wave 2 — 确认接口与验收**

- [x] **T002** 对照 Pi 1.6.0 的文件操作与 RPC `confirm`，登记写入审批的范围和请求时序 · `docs/increments/004-write-approval/plan.md`

## Phase 3: 在改动落盘前审阅并确认（P1）

### Tests（如适用）

**Wave 3 — 先复现缺口**

- [x] **T003** [US1] 扩展 `E2E-01`，加入写入前的 Diff、磁盘原文和允许操作。先在 003 基线确认缺少审批 · `tests/e2e/sidebar.test.ts`
- [x] **T004** [US1] 测试 `write` 的创建和拒绝、外部修改后的重新确认、等待期间重开及停止 · `tests/e2e/writeApproval.test.ts`
- [x] **T005** [US1] 生成预览、不同请求 ID、页面重开和工具完成事件，检查待答请求的打开和应答规则 · `tests/property/writeApproval.test.ts`

### Implementation

**Wave 4 — 连接 Pi、会话与侧栏**

- [x] **T006** [US1] 接入原生工具写入前的审批、原文复核与重试，随 RPC 构建和加载扩展 · `src/host/pi/writeApproval.ts`
- [x] **T007** [US1] 解析审批请求，保存当前待答项并按请求 ID 打开只读 VS Code Diff · `src/host/vscode/changePreview.ts`
- [x] **T008** [US1] 显示工具、路径和操作按钮，保留已有对话框操作 · `src/webview/dialogView.tsx`

**Checkpoint** 运行新增审批路径和属性用例，核对未批准时和批准后的目标文件。

## Final Phase: Polish

**Wave 5 — 回归和分发**

- [x] **T009** 更新 README、代码地图、功能地图与可靠性清单 · `docs/verification/feature-map.md`
- [x] **T010** 跑门禁和真实 Pi 的完整桌面套件，安装本轮 VSIX 验证编辑与写入，记录版本、退出码和报告 · `test-results/004-write-approval/verification.md`

## AC 覆盖自检

| AC | 覆盖任务 |
| --- | --- |
| AC-01 | T003、T006～T008、T010 |
| AC-02 | T004、T006～T008、T010 |
| AC-03 | T004、T006、T010 |
| AC-04 | T004～T008、T010 |
| AC-05 | T006、T010 |
