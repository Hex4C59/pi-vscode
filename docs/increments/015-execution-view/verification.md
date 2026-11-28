# 015 侧栏执行记录 — 验收记录

最终 VSIX 已安装到 ENIAC 的 VSCodium。已安装的 `out/chat.js`、`media/chat.css` 与本地文件 SHA-256 相同。以下结果来自 `test-results/execution-view/` 的既有运行材料。桌面用例使用 VSCodium 1.143.17232、Linux x64 和独立配置。被测工作区为 `e9c3c5983835fcbb0a8ade3a4fb0dde74dda6da5` 加未提交改动。已验证的安装包为该目录内的 `pi-execution.vsix`，SHA-256 为 `eb3b647b4deecfc72cab4e54960384bb750422bb62667ffa6c903228fc866433`。

## 用例与证据

下列证据路径均相对于 `test-results/execution-view/`。

| 验收范围 | 用例与结果 | 证据 |
| --- | --- | --- |
| AC-01 相邻分组 | `EXEC-P01` 以 300 组随机输入核对分组展开后内容与顺序。`npm run test:property` 共通过 78 项 | `properties.log` |
| AC-02 收起摘要、失败数与当前动作 | 旧视图的 `EXEC-01/02` 均失败。新组件能在有失败时显示失败数，运行时显示当前命令。`npm test` 共通过 163 项 | `red.log`、`tests.log` |
| AC-03 逐步排查 | `E2E-31` 对四步逐一核对命令或路径、状态、输入 JSON 与输出原文。第一步的错误给出实际和要求的对比度 | `final/E2E-31/steps.json`、`final/E2E-31/failed-step-sidebar.png` |
| AC-04 历史与窄栏 | 旧包恢复五步和最终回复，分组数预期 1、实际 0。候选包中首个单步直接可见，后续四步默认收起，摘要显示「4 步」「1 步失败」。280 px 下收起和展开均在视口内 | `baseline/run.log`、`baseline/E2E-31/history-sidebar.png`、`final/E2E-31/collapsed-sidebar.png`、`final/E2E-31/expanded-sidebar.png` |
| 既有路径回归 | `E2E-01/04/05/14/15/16/17/26/27/30/31`、`AC-05` 共 12 条桌面用例通过，覆盖写入审批、扩展工具、权限、历史恢复与窄栏布局 | `final/run.log`、`final/vitest.json`、`final/vsix.sha256` |

`E2E-31` 从选择器打开预先写入隔离目录的 Pi 会话，检验已结束步骤在真实桌面中的呈现。运行中摘要由 `EXEC-02` 的组件输入覆盖。首次桌面诊断、旧包红灯、复现命令及截图索引见 `desktop-report.md`。

## 既有验收变化（待维护者复核）

`E2E-01` 的单步编辑摘要从工具名 `edit` 改为「修改文件」。完成状态、展开可见的目标路径、批准后写入的磁盘内容及 Markdown 回复继续按原用例核对。`E2E-31` 单独验收多步摘要与失败详情。
