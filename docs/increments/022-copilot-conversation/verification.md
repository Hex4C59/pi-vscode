# 0.1.11 安装版外观与功能验收

日常 VSCodium 1.143.17232 已安装 `hex4c59.pi-vscode@0.1.11`。最终安装包为 `out/pi-vscode-0.1.11.vsix`，SHA-256 为 `9c9c2971a4848fdd66ac8f6c83043ab18efdc742d8ca25474f1b09682c2c609d`。构建使用 `69f1f9d` 和本次工作区修改。已逐一核对安装目录中的 `media/chat.css` 和 `media/codeBlock.css`。[安装记录](../../../test-results/022/installed-release.log)

对比图左侧取自用户提供的 726 × 1298 px 截图，右侧取自最终安装包。两个聊天面板都宽 692 px，使用 One Dark Pro，选中同一段 TypeScript。并排时裁去了外层工作台和中间留白，保留原像素。Pi 使用中文控件、自己的模型标识和 token 用量。语法着色由随包的 highlight.js 提供，个别标识符的颜色与参考图有差异。[同宽对比图](comparison.png)

| One Dark Pro 实测 | 用户参考图 | Pi 0.1.11 |
| --- | --- | --- |
| 聊天、提问、代码、输入表面 | `#21252b`、`#282e36`、`#282c34`、`#1d1f23` | 四处一致 |
| 正文左右边距 | 约 24 / 16 px | 24 / 16 px |
| 输入框左右边距和高度 | 约 12 / 12 px，高 78 px | 12 / 12 px，高 78 px |
| 五行代码片段 | 高 122 px | 高 123 px，首行距顶 11 px |
| 选中代码的底色 | `#333a46` | `#333a46`，选中时仍可辨认关键字、函数和数字的颜色 |

[实测数据](../../../test-results/e2e/2026-11-29T17-50-12.800Z-P0lwcD/E2E-37/geometry.json) · [代码选中原图](../../../test-results/e2e/2026-11-29T17-50-12.800Z-P0lwcD/E2E-37/wide-selection.png) · [320 px 浅色](../../../test-results/e2e/2026-11-29T17-50-12.800Z-P0lwcD/E2E-37/light-320.png) · [280 px 高对比](../../../test-results/e2e/2026-11-29T17-50-12.800Z-P0lwcD/E2E-37/contrast-280.png)

## 行为与证据

- 48 个桌面场景各自最近一次执行均通过。首包全量运行 45 个通过、3 个失败。最终包定向复验 5 个场景全部通过，其中包含原先失败的欢迎页和两个独立终端回退场景。逐文件比对首包与最终包，共 16,111 个文件，两份 CSS 有变化。[全量报告](../../../test-results/e2e/2026-11-29T17-23-23.584Z-TlRKtO/verification.json) · [中间复验](../../../test-results/e2e/2026-11-29T17-43-09.576Z-giJ4dI/verification.json) · [最终包报告](../../../test-results/e2e/2026-11-29T17-50-12.800Z-P0lwcD/verification.json) · [安装包差异](../../../test-results/022/release-difference.json)
- E2E-37 从 Pi 历史文件恢复同一段 TypeScript，核对消息时间、实际模型，以及两个工具累计 12 秒。回复复制后通过系统剪贴板粘贴，内容含完整 Markdown 围栏。从分隔线新建会话后可从历史返回。[桌面步骤](../../../test-results/e2e/2026-11-29T17-50-12.800Z-P0lwcD/E2E-37/steps.json)
- E2E-36 验证代码复制、语言识别、展开、长行滚动及重载。META-01 至 META-06 和两条属性用例覆盖实时与历史恢复、切换模型、队列、缺少元数据的历史记录和超过 12,000 字符的完整回复。[代码块步骤](../../../test-results/e2e/2026-11-29T17-50-12.800Z-P0lwcD/E2E-36/steps.json) · [记录链路用例](../../../test-results/022/metadata-final-targeted.log)
- `npm test` 共 185 项通过，2 项跳过。`npm run test:property` 单跑 84 项通过，类型检查、lint、格式和增量文档检查通过。[完整测试](../../../test-results/022/final-suite.log) · [属性测试](../../../test-results/022/property.log)

## 复现与修正

0.1.10 在相同会话中的正文左边距为 12 px，代码首行距顶 33 px。开发版首次验证通过几何和剪贴板检查，选高对比主题时工作台的虚拟列表尚未渲染目标行。测试改为在主题选择器中输入名称后选取。长 Markdown 的红测复现了结束和重载时的正文截断。

全量回归发现空会话图标受不对称边距影响。空会话改用对称边距后，原有的宽窄栏居中检查通过。终端回退用例按 Windows 路径身份核对 RPC 与终端的工作目录和 CLI。选中代码的底色改用编辑器主题值，实测从 0 个目标色像素增加到超过 1,000 个。[修正前选区取样](../../../test-results/022/selection-before.log) · [最终选区用例](../../../test-results/e2e/2026-11-29T17-50-12.800Z-P0lwcD/E2E-37/steps.json)

[0.1.10 红测](../../../test-results/022/before.log) · [旧版截图](../../../test-results/e2e/2026-11-29T16-57-16.931Z-3nNQFv/E2E-37/wide.png) · [工作台主题选择器](../../../test-results/022/layout-check.log) · [元数据红测](../../../test-results/022/metadata-red.log) · [长文红测](../../../test-results/022/metadata-long-markdown-red.log)
