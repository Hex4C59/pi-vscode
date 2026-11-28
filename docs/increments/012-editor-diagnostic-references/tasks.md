# 编辑器诊断引用 — 任务清单

## Phase 1: Setup

**Wave 1 — 需求与方案**

- [x] **T001** [US1] 核对四级诊断、快照边界、候选顺序和发送顺序，登记 012 · `docs/increments/012-editor-diagnostic-references/spec.md`、`docs/increments/012-editor-diagnostic-references/plan.md`、`docs/increments/README.md`

## Phase 2: Foundational

**Wave 1 — 首个红灯**

- [x] **T002** [US1] 从侧栏桥接入口模拟两次添加同位置、同消息的诊断，第一次为 Warning，第二次为 Error。按草稿顺序提交后断言发送端收到两份独立快照和两个对应等级。先运行定向用例，记录首个缺失行为及失败输出 · `tests/integration/diagnosticReferences.test.ts`

## Phase 3: 引用光标行的诊断并发送（P1）

### Tests（如适用）

**Wave 1 — T002 留证后，在不同文件准备以下用例**

- [x] **T003** [P] [US1] 用 fast-check 生成合法范围、光标行、四级诊断和多字节文本，验证零宽及跨行边界、候选排序、32768 与 32769 字节、快照与输入顺序 · `tests/property/diagnosticReferences.test.ts`
- [x] **T004** [P] [US1] 验证无活动文件、根外文件、无候选、取消选择及选择期间文档变更的提示和草稿保留。用相同消息逐一验证四级标签与请求等级名 · `tests/integration/diagnosticPicker.test.ts`
- [x] **T005** [P] [US1] 验证诊断按钮、预览原文和代码、按 ID 移除、共享 4 项额度，以及过期作用域回执的处理 · `tests/integration/composer.test.ts`、`tests/integration/diagnosticDraft.test.ts`
- [x] **T006** [P] [US1] 编写桌面路径，核对未保存 TypeScript 类型错误与 `@` 文件共同发送、预览、移除后发送、文件读取失败后的重试及回环模型请求 · `tests/e2e/diagnosticReferences.test.ts`

### Implementation

**Wave 2 — 接通快照和消息**

- [x] **T007** [US1] 定义诊断引用、四级映射、添加请求和带作用域的成功回执，扩展引用标签 · `src/contracts/sidebar.ts`
- [x] **T008** [US1] 按文档 URI 和主光标选出覆盖当前行的诊断，单项直接添加，多项使用原生选择器，保留等级、文字标签、位置和未保存的整行文本 · `src/host/vscode/diagnostics.ts`、`src/host/vscode/chatView.ts`
- [x] **T009** [US1] 校验路径与字节额度，每次签发独立 ID，按草稿顺序构造引用正文，接入桥接消息。运行 T002，检查两个等级的先后顺序并保留绿灯证据 · `src/host/vscode/attachments.ts`、`src/host/vscode/chatBridge.ts`

**Wave 3 — 完成草稿操作**

- [x] **T010** [US1] 添加「＋ 诊断」和可展开的快照预览，复用已有额度、移除、提交和失败重试路径，运行 T003 至 T006 · `src/webview/composer.tsx`、`src/webview/chatApp.tsx`、`src/webview/sidebarState.ts`

**Checkpoint**　用户能在未保存的 TypeScript 文件中添加诊断，检查原文后向 Pi 提问。模型请求含相对路径、行号、等级、消息和添加时的代码。同位置先后加入的警告与错误仍是两项。

## Final Phase: Polish

- [x] **T011** [US1] 补充操作说明和功能地图，记录诊断首次桌面验收及相邻选区、文件附件路径的回归范围 · `README.md`、`docs/verification/feature-map.md`
- [x] **T012** [US1] 运行 lint、格式检查、类型检查、全量测试和属性测试，使用干净 VSIX 执行所选桌面用例。记录被测提交、工作区状态、VSIX 摘要、模型请求、报告路径、红绿灯结果和属性失败的重放参数。七条验收通过后更新索引 · `docs/increments/012-editor-diagnostic-references/verification.md`、`docs/increments/README.md`

## AC 覆盖自检

| AC | 覆盖任务 |
| :--- | :--- |
| AC-01 光标行选择、取消和错误路径 | T003、T004、T008、T010 |
| AC-02 预览、移除和额度 | T003、T005、T006、T009、T010 |
| AC-03 添加时的代码与等级 | T002、T003、T006、T008、T009 |
| AC-04 真实请求、混合发送和重试 | T006、T009、T010、T012 |
| AC-05 混合等级候选顺序和文字标签 | T003、T004、T008 |
| AC-06 四级逐项核对 | T004、T005、T007、T009、T010 |
| AC-07 等级变化与添加顺序 | T002、T003、T009、T010 |
