# 工具权限模式 — 任务清单

> 任务行格式：`- [x] **T###** [P?] [US#] 描述 · exact/file/path`
> `[P]` 表示与同波次其他任务独立可并行；同一文件的任务禁止同波次。

## Phase 1: Setup

**Wave 1 — 独立（不同文件）：**

- [x] **T001** 确定模式、工具来源、审批与串行重启契约 · `docs/increments/011-tool-permissions/spec.md`、`docs/increments/011-tool-permissions/plan.md`

## Phase 2: Foundational

**Wave 1 — 独立（不同文件）：**

- [x] **T002** [P] 定义权限模式、生效状态与工具审批数据 · `src/session/agentPort.ts`、`src/contracts/sidebar.ts`
- [x] **T003** [P] 传递模式、核对 Pi 扩展就绪并更新打包入口 · `src/host/pi/piLauncher.ts`、`src/host/pi/piAgent.ts`、`scripts/esbuild.mjs`

## Phase 3: 选择权限并控制工具执行（P1）

### Tests（如适用）

**Wave 1 — 独立（不同文件）：**

- [x] **T004** [P] [US1] 生成模式、工具来源与确认结果，验证只读限制、扩展同名工具和取消 · `tests/property/toolPermissions.test.ts`
- [x] **T005** [P] [US1] 验证空闲切换、等待旧连接退出、同一会话恢复与旧结果隔离 · `tests/property/permissionSession.test.ts`、`tests/integration/permissionSession.test.ts`
- [x] **T006** [P] [US1] 验证启动模式、审批消息、选择器和宿主字段校验 · `tests/integration/permissionUi.test.ts`、`tests/integration/piLauncher.test.ts`
- [x] **T007** [P] [US1] 用真实 Pi 和回环模型验证三种模式、命令拒绝、批准、停止和重开恢复 · `tests/e2e/toolPermissions.test.ts`、`tests/fixtures/fake-model-server.ts`

### Implementation

**⟶ 等待 Wave 1 完成后：**

- [x] **T008** [US1] 将写入审批入口改为统一工具权限，保留写入前 Diff · `src/host/pi/toolPermissions.ts`、`src/host/pi/toolPermissionsProtocol.ts`
- [x] **T009** [US1] 串行重启并接续会话，清除失效工具审批 · `src/session/chatSession.ts`
- [x] **T010** [US1] 保存工作区选择并接入宿主消息 · `src/extension.ts`、`src/host/vscode/chatBridge.ts`
- [x] **T011** [US1] 在输入区显示模式选择器和工具确认卡 · `src/webview/permissionPicker.tsx`、`src/webview/chatApp.tsx`、`src/webview/dialogView.tsx`、`src/webview/sidebarState.ts`、`media/chat.css`

**Checkpoint**：默认确认模式下 Shell 和扩展工具等待批准；拒绝与停止不执行。只读模式阻止修改工具，自动模式不弹审批。切换前后的会话 ID、历史和目标文件一致。

## Final Phase: Polish

- [x] **T012** 删除旧打包入口和无调用字段，更新说明、功能地图与可靠性约定 · `README.md`、`ARCHITECTURE.md`、`docs/verification/feature-map.md`、`docs/verification/reliability-checklist.md`、`docs/syntax-notes.md`
- [x] **T013** 运行静态检查、全量测试、属性测试与桌面回归，复验干净 VSIX并保存红绿灯证据 · `test-results/011-tool-permissions/verification.md`（`test-results/` 不入库，已随工作区清理）
- [x] **T014** 完成增量索引和任务登记 · `docs/increments/README.md`、`docs/increments/011-tool-permissions/tasks.md`

验证记录当初存在 `test-results/011-tool-permissions/verification.md`。该目录写在 `.gitignore` 里，没有随仓库交付，现已不在工作区，因此不提供链接；本条目的验收结论以任务清单和[可靠性清单](../../verification/reliability-checklist.md)的 `R-16` 为准。

## AC 覆盖自检

| AC | 覆盖任务 |
| :--- | :--- |
| AC-01 | T002、T003、T005、T006、T010、T011 |
| AC-02 | T004、T007、T008 |
| AC-03 | T004、T006、T007、T008、T009、T011 |
| AC-04 | T004、T007、T008 |
| AC-05 | T005、T007、T009、T010 |
| AC-06 | T004、T005、T007、T009、T011 |
| AC-07 | T012、T013、T014 |
