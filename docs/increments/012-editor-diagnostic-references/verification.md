# 012 编辑器诊断引用 — 验证记录

被测版本为 `0b6500d3cf5eb4b2f5fa1cddf874d3137c20bd43` 加本次工作区改动，Linux x64，Node v26.13.1。日志路径相对于仓库根目录。

## 首个失败与回归

| 用例 | 实际结果 | 证据 |
| --- | --- | --- |
| `DIAGNOSTIC-01`，侧栏请求添加当前警告 | 基线未返回引用，实际 `[]`，预期 `[Warning]`。实现后，同位置、同消息的两次添加得到独立 ID，发送正文依次包含 `Warning`、`Error` 及各自未保存的代码 | `test-results/012-red.log`、`test-results/012-host-green.log` |
| 草稿状态与预览 | 新增的 9 个前端用例先失败，添加按钮、预览、共享额度、作用域和重试接通后，定向回归 15 项通过 | `test-results/012-webview-red.log`、`test-results/012-webview-green.log` |
| `E2E-28`，011 安装包对照 | 编辑器已标出未保存 TypeScript 错误，点击 `#attach-diagnostic` 时超时 | `test-results/e2e/2026-11-28T06-05-51.843Z-rzAkRf/verification.json` |

## 验收覆盖

| 条目 | 用例与观察结果 |
| --- | --- |
| AC-01、AC-05 | `DIAGNOSTIC-02/03/04`、`DIAGNOSTIC-P01` 覆盖直接添加、根外和无候选、取消、选择期间版本变化、四级混排及选择末项提示。范围生成覆盖零宽和跨行终点。 |
| AC-02、AC-03 | `DIAGNOSTIC-DRAFT`、Composer 用例和 `DIAGNOSTIC-P02` 检查可展开的文字预览、按 ID 移除、4 项共享额度、32768 与 32769 字节、添加时的独立快照。 |
| AC-04 | `E2E-28` 使用真实 TypeScript 服务与回环模型，检查同一草稿的失败重试与移除后的下一轮请求。 |
| AC-06 | `DIAGNOSTIC-02` 将同一消息依次作为四种单一等级，核对中文标签和提问中对应的 `Error`、`Warning`、`Information`、`Hint`。前端组件测试逐项检查预览。 |
| AC-07 | `DIAGNOSTIC-01` 和 `DIAGNOSTIC-DRAFT` 检查同位置的警告、错误各自保留，按草稿顺序提交。 |

## 首轮自动检查

- `npm test` 通过 45 个文件、154 个用例。`npm run test:property` 单跑通过 16 个文件、76 个用例，新增两项属性各生成 300 组输入。日志为 `test-results/012-tests.log`、`test-results/012-property.log`。
- `npm run check` 和 `npm run lint` 均通过。日志为 `test-results/012-check.log`、`test-results/012-lint.log`。
- 首次格式检查发现属性测试的换行问题，整理后通过 `npm run format:check`。文档结构通过 `bash scripts/check-docs.sh`。

## 首轮安装包与桌面验证

- VSCodium `1.143.17232` 在独立扩展目录中安装 `test-results/012-editor-diagnostic-references/pi-vscode-0.0.1.vsix`。包的 SHA-256 为 `cec3e6b6bf54ac4234213e412929fb855c1cf485e55296b3618fd6e368e7cc2c`。包内构建文件比对见 `test-results/012-editor-diagnostic-references/package-audit.log`。
- `E2E-28` 通过。第一次请求包含 `diagnostic.ts:2 · Error`、TypeScript 的报错原文、未保存的赋值语句和 `context.txt` 的最新正文。移除诊断后第二次请求仅含问题和文件。两次请求、截图及逐步结果保存在 `test-results/e2e/2026-11-28T06-07-19.543Z-Qvgvte/E2E-28/`。
- 旧包首次启动遇到运行目录只读，报告位于 `test-results/e2e/2026-11-28T06-05-06.856Z-31Wk7n/`。改用可写运行目录后复现了上表中的基线失败。

## 最终验收

- 分栏中激活其他类型的标签时，宿主检查当前活动组和文档。打开诊断选择器前检查文件的工作区归属和真实路径。工作台用例 `DIAGNOSTIC-05` 的红灯与绿灯见 `test-results/012-editor-red.log`、`test-results/012-editor-green.log`。
- 选择期间用请求 ID 和宿主作用域保护提交。`DIAGNOSTIC-PENDING` 的缩减反例为 `["",[],false,"success"]`，seed 为 `1753692982`，path 为 `0:0:0`。反例重放及 300 组异步序列通过。见 `test-results/012-race-red.log`、`test-results/012-race-replay.log`、`test-results/012-race-green.log`。
- 最终安装包位于 `test-results/012-editor-diagnostic-references/final/pi-vscode-0.0.1.vsix`，SHA-256 为 `74b7ec386241d5ccf1c0773449629d12f1504548b249bcaab3bef88e56c76005`。
- 干净 VSIX 通过 `E2E-01/02/03/04/13/17/18/19/28/29`，共 10 项。桌面报告为 `test-results/e2e/2026-11-28T06-24-42.399Z-EMW7Bn/verification.json`。同一目录下的 `E2E-28/model-request.json` 含混合发送与移除后的两次请求，`E2E-29/model-requests.json` 含四次单一等级请求。`E2E-29` 还通过原生选择器从四个候选中选择了提示。
- 最终 `npm test` 通过 47 个文件、156 项。`npm run check`、`npm run lint`、`npm run format:check` 通过。日志为 `test-results/012-final-{tests,check,lint,format}.log`。
- `npm run test:property` 与其他检查并行执行时，既有 `RPC-P01` 的 5000 毫秒用例超时。独立运行整套属性测试通过 17 个文件、77 项。两次输出分别在 `test-results/012-final-properties.log` 和 `test-results/012-final-properties-retry.log`。
