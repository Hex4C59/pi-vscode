# 粘贴截图 — 任务清单

## Phase 1: Setup

**Wave 1 — 独立（不同文件）**

- [x] **T001** 确定粘贴、发送、失败与恢复的验收行为 · `docs/increments/009-clipboard-screenshots/spec.md`

## Phase 2: Foundational

**Wave 1 — 独立（不同文件）**

- [x] **T002** 约定图片传输、宿主缓存和草稿回执 · `docs/increments/009-clipboard-screenshots/plan.md`

## Phase 3: 粘贴截图并随文字问题发送（P1）

### Tests（如适用）

**Wave 1 — 独立（不同文件）**

- [x] **T003** 验证宿主校验、字节快照和引用可用性 · `tests/integration/clipboardScreenshots.test.ts`
- [x] **T004** 生成图片字节与回执时序，验证图片快照和草稿 · `tests/property/clipboardScreenshots.test.ts`
- [x] **T005** 用编辑器剪贴板和真实 Pi 核对发送、错误和恢复 · `tests/e2e/clipboardScreenshots.test.ts`

### Implementation

**⟶ 等待 Wave 1 完成后**

- [x] **T006** 接收并校验粘贴数据，在宿主保留图片快照 · `src/contracts/sidebar.ts`、`src/host/vscode/chatBridge.ts`、`src/host/vscode/attachments.ts`
- [x] **T007** 接入输入框粘贴、等待与草稿保护 · `src/webview/composer.tsx`、`src/webview/chatApp.tsx`、`src/webview/sidebarState.ts`

**Checkpoint** 粘贴剪贴板中的 PNG，输入问题后发送。核对收到的回环模型请求与粘贴事件交付的字节。

## Final Phase: Polish

- [x] **T008** 更新使用说明和回归规则 · `README.md`、`ARCHITECTURE.md`、`docs/verification/feature-map.md`、`docs/verification/reliability-checklist.md`
- [x] **T009** 复验干净 VSIX 并登记结果 · `docs/increments/README.md`、[009 验收记录](../../../test-results/009-clipboard-screenshots/verification.md)

开发模式 31 条桌面用例通过。干净 VSIX 的 12 条用例包括真实剪贴板粘贴、图片和文字引用、草稿回执、命令补全与写入审批。 [全量桌面报告](../../../test-results/e2e/2026-11-25T10-46-21.250Z-W4A56Q/verification.json) · [独立安装报告](../../../test-results/e2e/2026-11-25T10-46-21.252Z-nUujFp/verification.json)

## AC 覆盖自检

| AC | 覆盖任务 |
| --- | --- |
| AC-01 | T004、T005、T007 |
| AC-02 | T003、T004、T005、T006、T007 |
| AC-03 | T003、T004、T005、T006、T007 |
| AC-04 | T005、T008、T009 |
