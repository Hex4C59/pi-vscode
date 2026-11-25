# 图片附件 — 任务清单

## Phase 1: Setup

**Wave 1 — 独立（不同文件）**

- [x] **T001** 确定图片的选择、发送和恢复路径 · `docs/increments/008-image-attachments/spec.md`

## Phase 2: Foundational

**Wave 1 — 独立（不同文件）**

- [x] **T002** 约定 Pi 的图片输入、文件验证和草稿回执 · `docs/increments/008-image-attachments/plan.md`

## Phase 3: 随问题发送一张图片（P1）

### Tests（如适用）

**Wave 1 — 独立（不同文件）**

- [x] **T003** 验证签发图片、限定格式和容量、读取失败及模型拒绝 · `tests/integration/imageAttachments.test.ts`
- [x] **T004** 生成图片字节、混合引用与异步回执，验证载荷和草稿 · `tests/property/imageAttachments.test.ts`
- [x] **T005** 用真实 Pi 验证选择、模型请求及错误后重试 · `tests/e2e/imageAttachments.test.ts`

### Implementation

**⟶ 等待 Wave 1 完成后**

- [x] **T006** 接入单选图片对话框、附件校验及图片发送 · `src/contracts/sidebar.ts`、`src/host/vscode/chatView.ts`、`src/host/vscode/chatBridge.ts`、`src/host/vscode/attachments.ts`、`src/session/agentPort.ts`、`src/session/chatSession.ts`、`src/host/pi/piAgent.ts`
- [x] **T007** 显示、替换和移除图片并保护草稿版本 · `src/webview/chatApp.tsx`、`src/webview/composer.tsx`、`src/webview/sidebarState.ts`

**Checkpoint** 从本地选一张图片，填写问题并发送。在回环模型请求中核对原始图片和问题。

## Final Phase: Polish

- [x] **T008** 更新说明并验证原有与新增路径 · `README.md`、`ARCHITECTURE.md`、`docs/verification/feature-map.md`、`docs/verification/reliability-checklist.md`
- [x] **T009** 检查干净 VSIX 并登记结果 · `docs/increments/README.md`、[008 验收记录](../../../test-results/008-image-attachments/verification.md)

开发模式 30 条桌面用例通过。独立安装 VSIX 的 10 条用例通过，覆盖图片发送与重试、`@`、选区、斜杠补全和写入审批。 [完整桌面报告](../../../test-results/e2e/2026-11-25T09-26-14.251Z-BAXPvd/verification.json) · [独立安装报告](../../../test-results/e2e/2026-11-25T09-31-53.093Z-qEAtdX/verification.json)

## AC 覆盖自检

| AC | 覆盖任务 |
| --- | --- |
| AC-01 | T003、T004、T005、T006、T007 |
| AC-02 | T003、T004、T005、T006、T007 |
| AC-03 | T003、T005、T006、T007 |
| AC-04 | T004、T005、T008、T009 |
