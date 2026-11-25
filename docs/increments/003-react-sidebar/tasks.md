# React 侧栏 — 任务清单

> 任务行格式为 `- [ ] **T###** [P?] [US#] 描述 · exact/file/path`。`[P]` 表示同一波次内可独立执行，各任务修改不同文件。下一波在前一波完成后开始。
> 新增行为先从旧侧栏或公开入口取得行为断言失败，再修改实现。等价迁移使用既有用例作为回归基线。红灯、绿灯和静态检查输出存入 `test-results/003-react-sidebar/`，桌面报告与截图存入 `test-results/e2e/`。 [需求契约](spec.md) · [技术方案](plan.md)

## Phase 1: Setup

**Wave 1 — 记录现有行为**

- [x] **T001** 用 `npm ci` 恢复锁定依赖，记录 Git SHA、工作区状态、Node、编辑器和随包 Pi 版本，按 README 配置独立桌面环境 · `package-lock.json`

**Wave 2 — 固定迁移基线**

- [x] **T002** 跑 `npm run check`、`npm test` 及现有桌面套件，保存 `E2E-01`～`E2E-09`、`E2E-11` 和 001 扩展验收的结果与报告路径 · `test-results/003-react-sidebar/baseline.md`

## Phase 2: Foundational

**Wave 3 — 准备构建与页面契约**

- [x] **T003** [P] 添加并锁定 React、React DOM 与对应类型，在 `tsconfig.json`、`tsconfig.test.json` 配置 JSX 和 TSX 文件覆盖 · `package.json`
- [x] **T004** [P] 按 plan 定义独立的页面快照、增量、带 requestId 的提问与设置结果，以及会话 ID、模型和推理档位的展示结构 · `src/contracts/sidebar.ts`

## Phase 3: 从 React 侧栏继续会话并调整设置（P1）

### Tests（如适用）

**Wave 4 — 从现有侧栏确认新增行为的红灯**

- [x] **T005** [P] [US1] 新增 `E2E-13`。让现有扩展对话框等待应答以延后命令接受结果，在等待时改动草稿再改回提交的文字，回答提示后断言仍保留编辑后的草稿。先确认旧侧栏清理了草稿，留存失败步骤与实际内容 · `tests/e2e/sidebarDraft.test.ts`
- [x] **T006** [P] [US3] 新增 `E2E-12`。配置两种档位集合不同的回环模型，打开 Settings、切换模型、选择档位，核对候选与 Pi 实际值，重开侧栏和切换会话后再次核对生效值。通过测试扩展记录当前模型与推理档位。先确认旧侧栏缺少 Settings 入口，留存失败步骤 · `tests/e2e/sidebarSettings.test.ts`

**Wave 5 — 定义状态与时序断言**

- [x] **T007** [P] [US1] 按 plan 编写 `SIDEBAR-P01`。生成合法快照、重复记录增量、草稿编辑和乱序结果，覆盖相同文本的后续编辑，断言记录按 ID 更新且只有匹配的当前版本被清空。再生成模型、会话及候选回执的变化，断言候选属于当前请求和当前模型 · `tests/property/sidebarState.test.ts`
- [x] **T008** [P] [US1] 编写 `BRIDGE-P01`。用可控绑定生成 `ready`、重复 `ready`、增量、异步操作完成及页面销毁重建，断言每个有效绑定先收快照、只订阅一次，异步结果只交付给发起动作且仍有效的绑定 · `tests/property/chatBridge.test.ts`
- [x] **T009** [P] [US3] 编写 `SETTINGS-01`。用可控 Pi 端口覆盖 RPC 拒绝、成功后 Pi 调整档位、模型与会话改变时刷新候选、忙时拒绝第二次设置和旧连接结果迟到。保留 `SESSION-01`～`SESSION-06` 的原有行为断言，按会话回执接口更新测试和 `tests/property/chatSession.test.ts` 的调用 · `tests/integration/chatSession.test.ts`

### Implementation

**Wave 6 — 适配 Pi 与实现页面状态**

- [x] **T010** [P] [US3] 在 `agentPort.ts` 声明推理档位查询、设置和生效值，在 `PiAgent` 映射 Pi 1.6.0 RPC，并补齐测试端口与 `tests/fixtures/fake-pi.cjs` 的响应 · `src/host/pi/piAgent.ts`
- [x] **T011** [P] [US1] 实现按 ID 合并的页面 reducer、草稿版本、请求匹配和候选失效规则。连接 `useSidebar.ts` 的监听、`ready`、草稿持久化及解绑 · `src/webview/sidebarState.ts`

**Wave 7 — 会话接口与 React 控件**

- [x] **T012** [P] [US3] 提供 `getSnapshot()` 与操作可用性，把提问结果交给发起调用，保留接受和轮次收尾时序。统一读取和修改模型与档位，按当前连接的候选校验选择，刷新 Pi 确认状态并返回失败原因 · `src/session/chatSession.ts`
- [x] **T013** [P] [US1] 实现 `composer.tsx`、`transcriptView.tsx` 和 `dialogView.tsx`，迁移 Enter／Shift+Enter／输入法、纯文本工具卡、净化 Markdown 和待答提示。更新 `media/chat.css` 的窄栏布局和主题色 · `src/webview/composer.tsx`
- [x] **T014** [P] [US2] 实现顶部会话标题、ID、新建、选择及改名控件，将操作交给宿主，依据宿主状态禁用忙时动作 · `src/webview/sessionPicker.tsx`
- [x] **T015** [P] [US3] 实现 Settings 的模型、推理档位、加载和错误展示。候选基于当前会话与模型刷新，表单显示 Pi 确认的值 · `src/webview/settingsView.tsx`

**Wave 8 — 接通宿主与页面**

- [x] **T016** [US1] 在 `src/host/vscode/` 拆出 `chatView.ts`、`chatHtml.ts` 和 `selection.ts`。实现桥接动作校验、快照握手、绑定的异步回执、工作台会话和命令入口、选区草稿与原生终端入口 · `src/host/vscode/chatBridge.ts`

**Wave 9 — 切换入口与同步桌面驱动**

- [x] **T017** [US1] 用 `main.tsx` 挂载 `chatApp.tsx`，组合对话、Session、Settings 与启动诊断。从 `extension.ts` 组装新宿主，由 esbuild 构建 TSX 浏览器入口。更新 ESLint 的 TSX 范围和消息分支检查，删除旧 `src/webview.ts`、`src/chatView.ts`、`src/protocol.ts`，搜索并清理旧导入 · `scripts/esbuild.mjs`
- [x] **T018** [US3] 更新 `workbench.ts`、`sidebar.test.ts` 和 `session.test.ts` 中对旧模型控件的定位。将 `AC-05` 的模型候选和已选值断言迁移到 Settings，保留实际模型请求、工具卡、钩子通知及会话写入结果的断言 · `tests/e2e/workbench.ts`

**Checkpoint** 运行 `npm run check`、`npm test` 和 `npm run test:property`。重跑 `E2E-12/13` 确认红灯转绿，并复跑 `E2E-01/02/03/04/05/06/07/08/09/11`。核对同一条工具增量的展开状态、待答请求重开、草稿时序及 Pi 生效设置的证据。

## Final Phase: Polish

**Wave 10 — 更新文档定位**

- [x] **T019** [P] 更新 README 的侧栏操作与 Settings 入口，并在 `ARCHITECTURE.md` 同步实际依赖方向、新构建入口和状态归属 · `README.md`
- [x] **T020** [P] 补充 React 挂载、按记录 ID 更新和 Webview 提问回执在本项目中的行为及源码位置 · `docs/syntax-notes.md`
- [x] **T021** [P] 在功能地图记录迁移后的控件和新增桌面路径，在可靠性清单更新触发路径，加入绑定、回执与设置同步用例 · `docs/verification/feature-map.md`

**Wave 11 — 正式验证与留证**

- [x] **T022** [P] 运行 `npm run lint`、`npm run format:check`、`npm run check`、`npm run test:property`、`npm test` 和文档结构检查。保存用例 ID 与退出码，属性失败时一并保存 `seed`、`path` 和最小反例 · `test-results/003-react-sidebar/final-gates.log`
- [x] **T023** [P] 跑开发树完整桌面套件，包含 001 扩展交互、002 持久会话和新增 `E2E-12/13`。保存模型请求、会话文件核对与截图。复核窄侧栏中的工具卡片展开、输入法组词、待答提示重开和工作区选区边界 · `test-results/003-react-sidebar/desktop.md`

**Wave 12 — 安装包与增量收尾**

- [x] **T024** 构建当前 VSIX。检查包内的宿主、`chat.js`、样式与 Pi CLI，记录 SHA-256。在独立扩展目录和用户数据中安装，使用随包 Pi 跑 `E2E-01/02/03/12` 并记录报告 · `out/pi-vscode-0.0.1.vsix`
- [x] **T025** 按 AC 汇总命令、结果、被测 Git SHA、工作区状态、编辑器、Node、Pi 和安装包信息。验收完成后登记任务与索引状态，运行 `bash scripts/check-docs.sh` 留证 · `test-results/003-react-sidebar/verification.md`

## AC 覆盖自检

| AC | 覆盖任务 |
| :--- | :--- |
| AC-01 提问、选区、工具与停止 | T002、T013、T016～T018、T022～T024 |
| AC-02 侧栏重开与草稿 | T005、T007～T008、T011～T013、T016、T022～T024 |
| AC-03 持久会话 | T002、T012、T014、T016、T018、T023 |
| AC-04 第三方扩展交互 | T002、T008、T013、T016、T018、T023 |
| AC-05 模型与推理档位 | T006～T007、T009～T012、T015～T016、T018、T023～T024 |
| AC-06 安装包可用 | T003、T017、T022、T024～T025 |
