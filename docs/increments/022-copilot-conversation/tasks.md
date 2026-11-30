# 与参考截图对齐的 Pi 对话界面 — 任务清单

## Phase 1: Setup
- [x] **T001** 量取参考截图的颜色和组件边距 · `docs/increments/022-copilot-conversation/plan.md`

## Phase 2: Foundational
- [x] **T002** 从 Pi 实时消息和历史读取可用的消息标记 · `src/host/pi/piAgent.ts`

## Phase 3: 阅读并接续代码对话（P1）
### Tests（如适用）
- [x] **T003** [US1] 以同尺寸、同内容的会话检查布局、复制和会话入口 · `tests/e2e/copilotConversation.test.ts`
### Implementation
- [x] **T004** [US1] 调整标题、对话记录与底部工具栏 · `media/chat.css`
- [x] **T005** [US1] 将语言和复制操作收进悬浮栏，增加回复操作行 · `src/webview/transcript/transcriptView.tsx`

## Final Phase: Polish
- [x] **T006** 核对安装版截图、功能回归和日常配置 · `docs/increments/022-copilot-conversation/verification.md`

## AC 覆盖自检
| AC | 覆盖任务 |
| :--- | :--- |
| AC-01 | T001、T002、T003、T004 |
| AC-02 | T002、T003、T005 |
| AC-03 | T003、T004、T006 |
| AC-04 | T003、T006 |
