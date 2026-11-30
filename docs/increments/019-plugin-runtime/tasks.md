# 应用 Pi 插件并显示插件输出 — 任务清单

## Phase 1: Setup
- [x] **T001** 登记需求与验收路径 · `docs/increments/019-plugin-runtime/spec.md`

## Phase 2: Foundational
- [x] **T002** 定义重连回执和显示快照 · `src/contracts/sidebar.ts`

## Phase 3: 应用并查看插件（P1）
### Tests（如适用）
- [x] **T003** [US1] 核对宿主应用流程 · `tests/integration/chatHost.test.ts`
- [x] **T004** [US1] 核对按键更新与连接生命周期 · `tests/property/pluginDisplay.test.ts`
### Implementation
- [x] **T005** [US1] 接续当前会话并发现命令 · `src/session/chatSession.ts`
- [x] **T006** [US1] 显示插件文本、应用操作和终端入口 · `src/webview/chatApp.tsx`

## Final Phase: Polish
- [x] **T007** 运行安装包桌面验证并记录结果 · `tests/e2e/pluginRuntime.test.ts`

## AC 覆盖自检
| AC | 覆盖任务 |
| :--- | :--- |
| AC-01 | T003、T005、T007 |
| AC-02 | T004、T006、T007 |
| AC-03 | T006、T007 |
