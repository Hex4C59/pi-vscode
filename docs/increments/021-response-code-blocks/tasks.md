# 回复里的代码片段 — 任务清单

## Phase 1: Setup
- [x] **T001** 核对上游只读代码块和本地回复路径 · `docs/increments/021-response-code-blocks/plan.md`

## Phase 2: Foundational
- [x] **T002** 用现有安装包和 Python 回复复现问题 · `tests/fixtures/codeBlockReply.ts`

## Phase 3: 阅读和复制回复代码（P1）
### Tests（如适用）
- [x] **T003** [US1] 走通窄栏、主题和剪贴板回归入口 · `tests/e2e/codeBlocks.test.ts`
### Implementation
- [x] **T004** [US1] 渲染语言、语法、预览和复制 · `src/webview/transcript/codeBlock.tsx`
- [x] **T005** [US1] 在净化后的 Markdown 中挂载代码片段 · `src/webview/transcript/responseMarkdown.tsx`

## Final Phase: Polish
- [x] **T006** 核对安装版截图和验证结果 · `docs/increments/021-response-code-blocks/verification.md`

## AC 覆盖自检
| AC | 覆盖任务 |
| --- | --- |
| AC-01 | T003、T004、T006 |
| AC-02 | T003、T004、T006 |
| AC-03 | T003、T005、T006 |
