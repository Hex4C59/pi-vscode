# Pi 插件设置 — 任务清单

> 任务行格式：`- [ ] **T###** [P?] [US#] 描述 · exact/file/path`
> `[P]` 表示与同波次其他任务独立可并行；同一文件的任务禁止同波次。

## Phase 1: Setup

**Wave 1 — 独立（不同文件）：**
- [x] **T001** 登记 018，确定插件管理用户路径、范围与验收标准 · `docs/increments/README.md`、`docs/increments/018-plugin-settings/spec.md`

## Phase 2: Foundational

**Wave 1 — 独立（不同文件）：**
- [x] **T002** [P] 定义插件清单、操作请求与回执契约 · `src/contracts/sidebar.ts`
- [x] **T003** [P] 封装 Pi SDK 包管理器，串行执行读取、安装、移除和更新 · `src/host/pi/piPlugins.ts`、`src/host/pi/piPluginsWorker.ts`

## Phase 3: 在设置页管理 Pi 插件（P1）

### Tests（如适用）

**Wave 1 — 独立（不同文件）：**
- [x] **T004** [P] [US1] 先写插件服务用例，覆盖作用域清单、安装、精确移除、更新和失败后保留配置 · `tests/integration/piPlugins.test.ts`
- [x] **T005** [P] [US1] 先写宿主消息用例，覆盖字段校验、请求关联和操作串行 · `tests/integration/chatHost.test.ts`
- [x] **T006** [P] [US1] 先写设置组件用例，断言插件布局、忙碌/错误/空态以及模型控件已移除 · `tests/integration/webviewComponents.test.ts`
- [x] **T007** [P] [US2] 更新桌面验收，覆盖用户级与项目级插件管理及窄栏布局 · `tests/e2e/pluginSettings.test.ts`

### Implementation

**⟶ 等待 Wave 1 完成后：**
- [x] **T008** [US1] 在宿主创建插件服务并接入 Webview 请求边界 · `src/extension.ts`、`src/host/vscode/chatView.ts`、`src/host/vscode/chatBridge.ts`
- [x] **T009** [US1] 设置页改为插件工具栏与清单，接入安装、移除、更新和刷新状态 · `src/webview/settingsView.tsx`、`src/webview/chatApp.tsx`
- [x] **T010** [US1] 优化插件设置布局、图标按钮、窄栏换行和状态样式 · `media/chat.css`、`media/icons/refresh-cw.svg`

**Checkpoint**：设置页只显示 Pi 插件；用户和项目包可区分，安装、移除、更新成功后刷新，失败保留清单；输入区模型选择器仍可用。

## Final Phase: Polish

- [x] **T011** 更新功能地图、可靠性清单、架构说明和验收记录 · `docs/verification/feature-map.md`、`docs/verification/reliability-checklist.md`、`ARCHITECTURE.md`、`docs/increments/018-plugin-settings/verification.md`
- [x] **T012** 运行格式、类型、lint、集成/属性测试、设置桌面用例、全量回归和安装包核对，记录证据 · `docs/increments/018-plugin-settings/verification.md`
- [x] **T013** 完成任务清单并把增量索引状态改为 done · `docs/increments/018-plugin-settings/tasks.md`、`docs/increments/README.md`

## AC 覆盖自检

| AC | 覆盖任务 |
| :--- | :--- |
| AC-01 | T006、T009 |
| AC-02 | T003、T004、T006、T009 |
| AC-03 | T004、T005、T009 |
| AC-04 | T004、T005、T008、T009 |
| AC-05 | T003、T004、T009 |
| AC-06 | T003、T004、T008 |
| AC-07 | T006、T009、T012 |
| AC-08 | T007、T010、T012 |
