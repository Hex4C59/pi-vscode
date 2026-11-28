# 输入区模型与推理档位选择 — 技术方案

## Technical Context

- 既有代码库使用 React 渲染 `src/webview/composer.tsx` 输入区，`src/webview/chatApp.tsx` 已持有设置请求和回执状态。
- 既有 `src/contracts/sidebar.ts` 定义模型身份、档位候选和设置消息。`src/session/chatSession.ts` 校验候选并在应用后读取 Pi 的实际状态。
- `master` 的生产界面是本次样式依据（`origin/master` 的 `85ffbf9`，`src/webview/chat/composer/model-picker.tsx` 与 `src/webview/chat/candidate.css`）。本分支由 `src/webview/modelPicker.tsx` 渲染入口、面板和滑块。

## Constitution Check

沿用 `AGENTS.md` 的边界约定，在会话层核对 Pi 候选，前端只消费契约中的类型。按可观察路径先测后改。验证可复用真实 Pi 桌面用例的状态记录，以及既有 `SIDEBAR-P01` 对乱序回执的检查。

## Architecture & Module Breakdown

输入区从当前 `status` 渲染组合按钮。打开 `#model-popover` 时，`chatApp.tsx` 向宿主请求候选。面板以模型按钮为定位基准。候选收起时，上方显示档位，中间的模型标题 `#model-current` 控制 `#model-list` 展开与收起，下方显示紧凑三色滑块。选定模型后关闭面板，切换模型沿用当前连接。再次打开时，`#thinking-slider` 以确认模型的档位排列刻度。文字与附件继续由输入区持有。

## Data Model（如适用）

模型身份是 `SidebarModel` 中的 `(provider, id)`。列表项保留两个原始字段，按钮可在窄栏缩短显示。`SidebarSettingsCandidates.models` 是当前连接提供的模型，`thinkingLevels` 归属于回执指定的当前模型。等待中的选择与已确认的 `status.model`、`status.thinkingLevel` 分别呈现。

## API / Interface Contracts（如适用）

沿用 `read_settings(requestId)`、`set_model(requestId, model)` 和 `set_thinking_level(requestId, level)`。`settings_result` 以 `requestId` 和 `sessionId` 匹配当前请求与会话。成功后展示当前会话的新候选，失败则展示 `error`。按钮取值使用 Pi 状态，能否修改遵循 `status.actions.canChangeSettings` 与当前请求是否结算。

## Key Technical Decisions

- 选择项直接携带 Pi 的模型对象。展示名可能重复，按对象中的两个字段提交可以区分不同提供方下的同名模型。
- 复用设置消息与会话校验。另存一套默认值会让切换会话后看到的按钮与实际采用的模型产生分歧。
- Tab、Shift+Tab 和 Enter 操作入口、标题和候选按钮，Esc 关闭面板。滑块沿用 `input[type=range]` 的焦点和可访问性语义，用档位文字报告当前值。方向键按刻度移动，Home、End 选择首末档。
- 拖动时用局部预览位置更新手柄、填充和档位文字。松手时取最近刻度，只对有变化的档位发送一次 `set_thinking_level`。可用档位不足两项时禁用滑块。
- `media/effortSlider.css` 绘制珊瑚红、蓝、金黄渐变轨道、刻度与手柄，仅在最高档叠加流动高光。`prefers-reduced-motion: reduce` 关闭高光动画和手柄、填充过渡。
- `media/chat.css` 负责面板定位和窄栏布局，候选收起时面板宽度不超过 248 px，高度小于 90 px。宽度 ≤320 px 时收起组合按钮上的档位文字，打开面板仍能读到档位。

## Risks & Open Items

- 迟到的设置结果可能在切换会话后到达。按请求和会话归属过滤，复用 `SETTINGS-01`、`SIDEBAR-P01` 作回归。
- `E2E-32` 的目标路径见[功能地图](../../verification/feature-map.md#e2e-32-在输入区切换当前会话的模型与档位)。分别在 280、400、640 px 侧栏宽度下核对面板边界、选中关闭、拖动期间的设置请求数为零、松手提交及 Pi 确认值。键盘、动效与带附件草稿按同一契约留证。
- 旧版测试记录已归档，新版被测版本、用例结果和截图待最终验收时补入[验收记录](verification.md)。
