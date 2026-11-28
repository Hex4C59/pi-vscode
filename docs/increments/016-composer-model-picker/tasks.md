# 输入区模型与推理档位选择 — 任务清单

## Phase 1: Setup

- [x] **T001** 登记 016，确定用户路径和验收条件 · `docs/increments/README.md`、`docs/increments/016-composer-model-picker/spec.md`

## Phase 2: Foundational

- [ ] **T002** 核对既有设置请求、候选归属与忙时保护，回归 `SETTINGS-01` 和 `SIDEBAR-P01` · `tests/integration/chatSession.test.ts`、`tests/property/sidebarState.test.ts`

## Phase 3: 在输入区切换模型和推理档位（P1）

### Tests（如适用）

**Wave 1**

- [ ] **T003** [P] [US1] 先验证显示确认值、忙时禁用、提交两个提供方下的同名模型，以及设置失败后保留原值 · `tests/integration/composer.test.ts`
- [ ] **T004** [P] [US1] 按新版 `E2E-32` 在 280、400、640 px 侧栏中核对面板相对模型按钮定位。候选收起时，宽度不超过 248 px，高度小于 90 px。核对居中标题展开候选、选中关闭、拖动预览与松手提交、方向键和 Home/End，以及草稿附件保留、会话 ID 和零提问 · `tests/e2e/sidebarSettings.test.ts`

旧版 `E2E-32` 验证的是打开即显示候选与档位下拉框的界面。原报告、截图与 VSIX 摘要见[历史验收记录](verification.md)。新版验收待补。

### Implementation

**Wave 2**

- [ ] **T005** [US1] 从模型按钮打开紧凑面板，顶部显示档位，中间显示模型名，底部显示紧凑三色滑块。点击模型名展开候选。选定后关闭面板，按 provider/id 应用选择，再打开时滑块刻度随确认模型刷新 · `src/webview/modelPicker.tsx`、`src/webview/chatApp.tsx`、`media/chat.css`
- [ ] **T006** [US1] 核对三色渐变滑块的拖动预览和松手单次提交。覆盖方向键、Home/End、Esc、最高档流动高光与系统减少动态效果 · `src/webview/modelPicker.tsx`、`media/effortSlider.css`

**Checkpoint**：在 280 px 侧栏输入带引用的问题，用键盘展开标题并选择模型，再次打开面板调整档位。关闭后核对草稿、引用和 Pi 的确认值。

## Final Phase: Polish

- [x] **T007** 更新输入区使用说明和桌面验收路径 · `README.md`、`docs/verification/feature-map.md`
- [ ] **T008** 核对相关模型、图片重试和侧栏布局用例，运行类型、lint、格式、单测及属性检查，记录红灯和最终报告、被测版本与截图后更新索引 · `docs/increments/016-composer-model-picker/tasks.md`、`docs/increments/README.md`

## AC 覆盖自检

| AC | 覆盖任务 |
| :--- | :--- |
| AC-01 | T002、T003、T005 |
| AC-02 | T003、T004、T005 |
| AC-03 | T002、T003、T004、T005 |
| AC-04 | T004、T006 |
| AC-05 | T004、T005、T008 |
| AC-06 | T006、T008 |
