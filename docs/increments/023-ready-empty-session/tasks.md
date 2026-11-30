# 在已就绪的空会话中继续草稿 — 任务清单

实施和实测结果见[安装版验收](verification.md)。

## Phase 1: Setup

- [x] **T001** 用 0.1.11 的本机 `new_session` 4.44 秒、沙盒初始化 2.63 秒、资源重载 1.31 秒作对照，记录桌面验收使用的候选版本与运行环境 · `scripts/run-e2e.mjs`

## Phase 2: Foundational

- [x] **T002** 准备可控的 Pi 状态、整棵历史树、预分配文件路径和 RPC 调用记录，使集成用例能区分读取状态与实际新建 · `tests/fixtures/fake-pi.cjs`

## Phase 3: 继续草稿或新建独立会话（P1）

### Tests（如适用）

**Wave 1 — 建立行为用例**

- [x] **T003** [P] [US1] 覆盖空树、仅初始设置和重复点击，断言同 ID、零次 `new_session`、无新建等待状态。对命名、已落盘、对话、后台消息、隐藏条目、插件待应用逐项断言普通新建 · `tests/integration/chatSession.test.ts`
- [x] **T004** [P] [US1] 用 `fast-check` 生成会话状态、分支记录和读取期间的事件顺序，核对连点、未确认字段和失效连接 · `tests/property/chatSession.test.ts`、`tests/property/emptySessionHistory.test.ts`
- [x] **T005** [P] [US2] 从符合复用条件的会话显式新建，核对 Pi 的 `session_start`、实际生效的权限模式和不同的新 ID · `tests/integration/permissionPi.test.ts`
- [x] **T006** [P] [US1] 为 E2E-38 记录顶栏点击到本次宿主确认可发送的毫秒数，核对焦点、草稿和原 ID。发送后点顶栏新建，再从空会话点「更多 → 新建独立会话」，核对两次新 ID · `tests/e2e/session.test.ts`

**Wave 2 — 保留等待与返回回归**

- [x] **T007** [US2] E2E-35 先在原会话完成一轮对话，再用 `holdNewSession` 暂缓真实新建。验证等待中编辑草稿、返回原 ID、再次新建放行、恢复底部菜单并向新 ID 发送 · `tests/e2e/session.test.ts`

### Implementation

**Wave 3 — 确认新增行为用例在旧实现上失败后，补充两端契约**

- [x] **T008** [P] [US1] 在侧栏 `new_session` 消息中表达「允许复用」，未指定时走显式新建 · `src/contracts/sidebar.ts`
- [x] **T009** [P] [US1] 用会话状态表达是否空闲且无消息，用历史结果表达是否仅有初始设置 · `src/session/agentPort.ts`

**Wave 4 — 接入 Pi 与会话层**

- [x] **T010** [P] [US1] 从 `get_state` 的计数和运行标记、`get_entries` 的原始条目提取证据，保留非当前分支和插件记录对复用资格的影响 · `src/host/pi/piAgent.ts`
- [x] **T011** [P] [US1] 在空闲操作内检查身份、名称、落盘情况、历史和插件待应用状态，等待回执后再核对当前连接。只有普通新建才发布等待编号，沿用原有权限确认、取消和返回流程 · `src/session/chatSession.ts`

**Wave 5 — 接通两个入口**

- [x] **T012** [P] [US2] 将 Webview 的复用意图传给会话层，显式独立新建直接走原有 Pi 请求 · `src/host/vscode/chatBridge.ts`
- [x] **T013** [P] [US1] 接入顶栏「＋」和「更多 → 新建独立会话」，顶栏点击后聚焦原草稿输入框并保留文字和附件 · `src/webview/chatApp.tsx`

**Checkpoint** 同一空会话连续点顶栏「＋」仍可在原 ID 发送。已有一轮对话时点顶栏「＋」，或从空会话点显式新建，都由 Pi 初始化并确认新 ID。

## Final Phase: Polish

- [x] **T014** 运行 `npm run check`、`npm run lint`、`npm run format:check`、`npm run test:property` 和 `npm test`，保留失败用例及属性测试的缩减反例 · `package.json`
- [x] **T015** 运行 `npm run test:e2e -- -t 'E2E-35|E2E-38'`，核对 E2E-38 的 `latency.json` 和 E2E-35 的等待截图、返回及发送步骤。按 R-04、R-08、R-16 回归会话恢复与权限，记录运行报告路径和被测版本 · `scripts/run-e2e.mjs`

## AC 覆盖自检

| AC | 覆盖任务 |
| :--- | :--- |
| AC-01 | T002、T003、T004、T009、T010、T011 |
| AC-02 | T003、T006、T008、T011、T012、T013 |
| AC-03 | T002、T003、T004、T006、T010、T011 |
| AC-04 | T005、T006、T008、T011、T012、T013、T015 |
| AC-05 | T001、T006、T015 |
| AC-06 | T007、T011、T015 |
