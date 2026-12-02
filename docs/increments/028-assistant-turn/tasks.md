# 多步助手回复 — 任务清单

## Phase 1: Setup
- [x] **T001** 复现管道退出码与重复页脚 · tests/integration/piLauncher.test.ts

## Phase 2: Foundational
- [x] **T002** 保留只有用量的消息 · src/session/transcript.ts

## Phase 3: 审阅完整的一轮执行（P1）
### Tests（如适用）
- [x] **T003** 验证轮次边界与多次调用用量 · tests/property/assistantTurn.test.ts
### Implementation
- [x] **T004** 合并页脚并统一工具标题 · src/webview/transcript/transcriptView.tsx
- [x] **T005** 对 RPC 子进程启用管道失败状态 · src/host/pi/piLauncher.ts

## Final Phase: Polish
- [x] **T006** 核对桌面历史记录、运行中状态与项目检查 · tests/e2e/copilotConversation.test.ts

## AC 覆盖自检
| AC | 覆盖任务 |
| --- | --- |
| AC-01 | T003、T004 |
| AC-02 | T002、T003、T006 |
| AC-03 | T001、T005 |
