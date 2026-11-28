# 队列与插话 — 任务清单

> 任务行格式：`- [ ] **T###** [P?] [US#] 描述 · exact/file/path`
> `[P]` 表示与同波次其他任务独立可并行；同一文件的任务禁止同波次。

## Phase 1: Setup

**Wave 1 — 独立（不同文件）：**

- [x] **T001** 约定队列事件、运行中提交与停止全部的契约 · `docs/increments/010-queue-and-steering/plan.md`

## Phase 2: Foundational

**Wave 1 — 独立（不同文件）：**

- [x] **T002** [P] 声明 `AgentQueue`、`queue_update` 与三个端口方法 · `src/session/agentPort.ts`
- [x] **T003** [P] 增加队列状态、`canEnqueue`、提交模式和草稿回填消息 · `src/contracts/sidebar.ts`

## Phase 3: 运行中插话、追加与停止全部（P1）

### Tests（如适用）

**Wave 1 — 独立（不同文件）：**

- [x] **T004** [P] [US1] 生成提交流与队列事件的交错，验证分流、缓存和旧连接隔离 · `tests/property/queueSession.test.ts`
- [x] **T005** [P] [US2] 核对三个 RPC 命令与 `queue_update` 的映射 · `tests/integration/piQueue.test.ts`
- [x] **T006** [P] [US3] 验证停止全部的顺序、草稿回填与拒绝原因 · `tests/integration/queueSession.test.ts`
- [x] **T007** [P] [US1] 用真实 Pi 和回环模型走通插话、追加与停止全部 · `tests/e2e/queueSteering.test.ts`

### Implementation

**⟶ 等待 Wave 1 完成后：**

- [x] **T008** [US2] 映射 `steer`、`follow_up`、`clear_queue` 与 `queue_update` · `src/host/pi/piAgent.ts`
- [x] **T009** [US1] 按阶段分流提交、缓存队列、停止时先清空再中止并回填草稿 · `src/session/chatSession.ts`
- [x] **T010** [US1] 校验 `mode` 并传给会话提交入口 · `src/host/vscode/chatBridge.ts`
- [x] **T011** [US1] 显示队列列表、切换插话与追加、回填草稿 · `src/webview/chatApp.tsx`、`src/webview/composer.tsx`、`src/webview/sidebarState.ts`、`media/chat.css`

**Checkpoint** 运行中提交一条插话和一条追加，队列区与 `queue_update` 一致；点击停止全部后队列清空、文字回到草稿，Pi 按 `clear_queue`、`abort` 的顺序收到命令。

## Final Phase: Polish

- [x] **T012** 更新功能地图、可靠性清单、使用说明和架构说明 · `docs/verification/feature-map.md`、`docs/verification/reliability-checklist.md`、`README.md`、`ARCHITECTURE.md`
- [x] **T013** 复验干净 VSIX 并登记结果 · `docs/increments/README.md`、`test-results/010-queue-and-steering/verification.md`

## AC 覆盖自检

| AC | 覆盖任务 |
| --- | --- |
| AC-01 | T004、T007、T009、T011 |
| AC-02 | T004、T005、T007、T008、T009 |
| AC-03 | T004、T006、T009、T011 |
| AC-04 | T002、T004、T005、T006、T009、T010 |
| AC-05 | T003、T007、T011、T012、T013 |
