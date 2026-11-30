# 独立会话的首条消息 — 任务清单

## Phase 1: Setup
- [x] **T001** 在日常配置下记录扩展加载和真正新建的首次请求 · `test-results/024/`

## Phase 2: Foundational
- [x] **T002** 为独立会话的侧栏 RPC 提供预检开关 · `src/host/pi/piLauncher.ts`

## Phase 3: 新建后发送并使用工具（P1）
### Tests（如适用）
- [x] **T003** 为目录有效期、身份和刷新建立回归用例 · `my-pi-extensions/copilot-auto/tests/catalog-reuse.test.ts`
- [x] **T004** 用可控的沙盒探测覆盖等候、失败和会话切换 · `my-pi-extensions/sandbox/tests/session-preflight.test.ts`
### Implementation
- [x] **T005** 复用同一身份的模型目录 · `my-pi-extensions/copilot-auto/extensions/copilot-auto.ts`
- [x] **T006** 由当前会话的预检结果放行工具 · `my-pi-extensions/sandbox/src/session-preflight.ts`

## Final Phase: Polish
- [x] **T007** 复测安装版、首条请求和实际工具，记录样本 · `docs/increments/024-independent-session-start/verification.md`

## AC 覆盖自检
| AC | 覆盖任务 |
| :--- | :--- |
| AC-01 | T001、T002、T007 |
| AC-02 | T003、T005 |
| AC-03 | T002、T004、T006、T007 |
| AC-04 | T007 |
