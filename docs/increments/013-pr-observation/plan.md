# PR 自动检查 — 技术方案

## Technical Context

现有 `package-lock.json` 固定依赖，`package.json` 定义四条检查命令。新增 GitHub Actions `pull_request` 入口，沿用项目验证过的 Node 26.13.1。

## Constitution Check

候选提交使用 GitHub 托管的临时运行器、只读仓库权限和独立依赖安装。测试先覆盖 PR 入口与摘要，再接入工作流。观察模式由评审者在 Checks 页面读取结果。

## Architecture & Module Breakdown

入口工作流并列调用四次可复用工作流。每项作业检出事件中的 head SHA，执行 `npm ci` 后运行指定的 npm 脚本。汇总作业在单独的运行器读取 `needs`，使用运行尝试链接定位日志。

## Data Model（如适用）

每项检查有固定的作业名和 Actions 作业结论。摘要显示基础提交、候选提交和本次运行的尝试编号。

## API / Interface Contracts（如适用）

可复用工作流接收调用方指定的 npm 脚本名。汇总作业使用 Actions 事件提供的元数据，将 Markdown 写入 `GITHUB_STEP_SUMMARY`。

## Key Technical Decisions

四项检查并行运行，各有独立的退出状态和日志。摘要使用平台结论，评审者能识别安装失败和测试失败。工作流及测试来自本次 PR，可信基准门禁的上线条件见 `docs/verification/ci-gate.md`。

## Risks & Open Items

首次远端 PR 需要验证仓库 Actions 设置、托管运行器依赖安装和 Checks 页面展示。外部贡献者的运行可能需要维护者在 GitHub 批准。
