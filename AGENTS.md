本项目是基于 Pi agent 开发的 VS Code 扩展，扩展宿主通过 RPC（JSONL，stdin/stdout）与 pi 子进程通信。

# 编码规范

1. 不写多余的防御性代码。只在真会失败、失败后要恢复的地方处理错误（子进程启动、外部 IO）；不要用 try/catch 给内部调用兜底，也不要"以防万一"加空值判断。
2. 注释用直白的中文，不堆术语。写"把 pi 的事件转成面板消息"，不写"薄壳适配层"。
3. 每个文件开头写一行用途说明，例如"面板：连接 webview 与 pi 会话"，让人先知道该不该读这个文件。
4. 不为兼容性让步。新设计推翻旧结构时直接改，不保留旧接口、旧字段和兼容分支。
5. 注释只写"为什么这么写"，语法解释不进源码。遇到不熟悉的语法、API、术语，讲清楚之后写进 `docs/syntax-notes.md`（按术语分节：是什么、什么行为、对应哪段代码），源码里只留一句为什么。
6. 类和它的对外方法要写一行注释，用 `/** */` 而不是 `//`，否则悬停提示里看不到。构造函数和一眼能看懂的小函数不必写。

## 格式与命名

- 用 Prettier 统一排版。两个空格缩进，默认双引号，语句末尾加分号，多行结构保留尾逗号，使用 LF 换行。`printWidth` 设为 100。
- 变量、函数和源码文件用 `camelCase`，类和类型用 `PascalCase`。
- 纯类型导入用 `import type`。同一模块也导入运行时值时，在导入列表中的类型名前加 `type`。
- 主动不等待异步调用时，用 `void` 表明意图，并确认可能的拒绝由哪里处理。

# 架构图

- 为本仓库绘制或更新架构图前（包括在架构设计中主动配图），先读取并应用 [drawio-architecture 技能](.agents/skills/drawio-architecture/SKILL.md)。默认交付可编辑的 `.drawio` 和同名 `.png`，用户明确指定格式时按其要求交付。

# 开发验证

- 写代码前列出用户路径与可观察结果，修缺陷先复现。对可自动验证的缺陷修复或行为变更，读取 [TDD 技能](.agents/skills/tdd/SKILL.md)，默认在同一轮先确认测试失败，再修改实现并运行回归。
- 替换实现或移除功能时，在同一次改动中检查旧入口及其依赖，删除确认已无调用方的代码和配置，更新相关测试与文档，并验证仍受支持的用户路径。
- 变更涉及协议编解码、流分帧、状态时序，或有明确不变量的转换时，先从协议、已确认的用户需求或文档约定确定属性、合法输入和预期结果。AI 负责把尚未覆盖的属性写成 `tests/property/` 中的可执行用例，包括输入生成器和断言。运行 `npm run test:property`，由 `fast-check` 自动生成输入、搜索并缩减反例。验证和失败留证见[可靠性清单的属性测试规则](docs/verification/reliability-checklist.md#属性测试)。
- 用 `npm run lint`、`npm run format:check`、`npm run check` 和 `npm test` 快速反馈。用 `npm run format` 整理排版。按 `docs/verification/reliability-checklist.md` 选择 E2E，用户路径见 `docs/verification/feature-map.md`。Pi 中可运行 `/skill:verify-pi-vscode`。
- 交付时记录用例、结果、被测版本和证据路径。评审既有验收标准的变化，并保留失败证据。

## 文档结构约定

### 目录结构
所有增量文档放在 `docs/increments/` 下，每个增量一个文件夹：

docs/increments/
└── <NNN>-<slug>/
    ├── spec.md      # 需求契约：What + Why + 验收标准
    ├── plan.md      # 技术方案：How + 技术决策 + 风险
    └── tasks.md     # 任务清单：按波次排序的可执行任务

### 命名规则
- `<NNN>`：三位数字，从 001 开始，全局递增，永不复用（即使增量被废弃）。
- `<slug>`：小写、短横线连接的语义化名称，如 `user-auth`、`export-api`。
- 文件夹一旦创建，不重命名。

### 生成流程（每个新增量必须遵守）
1. 创建新增量前，先读 `docs/increments/README.md`，取“下一个可用编号”。
2. 按 spec → plan → tasks 顺序生成；后一文档必须读取前一文档作为输入。
3. 每份文档必须基于 `docs/templates/` 中对应模板的章节结构，不得随意增删一级章节。
4. 创建增量后，更新 `docs/increments/README.md` 索引（新增一行，并更新“下一个可用编号”）。
5. 每次生成或更新文档后运行 `bash scripts/check-docs.sh`；脚本按索引状态判断文件是否齐备：`planned`、`in-progress` 只要求 `spec.md`，已有的 `plan.md`、`tasks.md` 不强制补齐但不能跳阶段（无 spec 不成 plan，无 plan 不成 tasks），`done` 要求三份齐备。报错就修正后重跑，直至通过。

### 禁止
- 不得在 `docs/increments/` 之外创建 spec/plan/tasks 文件。
- 不得跳过 plan.md 直接由 spec 生成 tasks，除非 spec 中显式标注“技术方案不言自明”并说明理由。
- 不得复用已废弃增量的编号。
