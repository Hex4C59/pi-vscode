# 013 PR 自动检查 — 本地验收

被测版本为 `8c2d75a` 加 013 工作区改动。环境为 Linux x64、Node 26.13.1、npm 12.2.3。以下日志保存在 `test-results/013-pr-observation/`。

| 用例 | 结果 | 日志 |
| --- | --- | --- |
| `CI-01/02` | 添加工作流前 4 项失败。接入后 4 项通过，覆盖 PR 触发、候选检出、独立作业及成功、失败和缺失证据的实际摘要输出 | `red.log`、`green.log` |
| 工作流语法 | actionlint 1.7.7 检查两个工作流通过 | `actionlint/output.log` |
| 依赖安装 | 在空目录用本次 `package.json` 和锁文件执行 `npm ci`，完成安装 | `install.log` |
| 类型、lint、格式 | `npm run check`、`npm run lint`、`npm run format:check` 通过 | `check.log`、`lint.log`、`format.log` |
| 全量集成与属性测试 | 并行检查期间 `RPC-P01` 超过原有 5 秒上限。独立重跑 `npm test` 通过 48 个文件、160 项 | `tests.log`、`tests-retry.log` |

首个 GitHub PR 的 Checks 页面和运行链接留待远端试运行核对，步骤见[CI 门禁](../../verification/ci-gate.md)。
