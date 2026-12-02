# 界面语言任务清单

## Phase 1: Setup
- [x] **T001** 记录范围与切换路径 · docs/increments/026-interface-language/spec.md

## Phase 2: Foundational
- [x] **T002** 注册配置与语言资源 · package.json

## Phase 3: 切换界面语言（P1）
### Tests（如适用）
- [x] **T003** [US1] 覆盖设置、切换与重载 · tests/e2e/interfaceLanguage.test.ts
### Implementation
- [x] **T004** [US1] 同步宿主设置与侧栏译文 · src/host/vscode/chatView.ts

## Final Phase: Polish
- [x] **T005** 记录结果与新增语言方法 · README.md

## AC 覆盖自检
| AC | 覆盖任务 |
| :--- | :--- |
| AC-01 | T002、T003 |
| AC-02 | T003、T004 |
| AC-03 | T002、T005 |
