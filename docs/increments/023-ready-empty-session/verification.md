# 欢迎页新建会话耗时验收

Windows x64、VSCodium 1.143.17232、Node 24.22.1、随包 Pi 1.6.0。日常配置已安装 `hex4c59.pi-vscode@0.1.12`。安装前以桌面报告核对了 `out/pi-vscode-0.1.12.vsix` 的 SHA-256 `dabf1128367675ac681d67dea2224af3fbd89e4bc3748a5849ae20447b3b1748`。[安装记录](../../../test-results/new-session-latency/installed.log)

## 本机耗时

0.1.11 在已经打开的欢迎页点「＋」会调用 `new_session`，重新加载资源并运行沙盒的会话初始化。用日常插件配置在已启动的 Pi 进程中实测该命令耗时 4,436 ms，接下来读取状态和历史约 6 ms。另一次分段测量共 4,030 ms，资源重载 1,313 ms，沙盒启动回调 2,626 ms。[命令计时](../../../test-results/new-session-latency/local-timed/timing.json) · [分段计时](../../../test-results/new-session-latency/local-bundle-stages/stages.jsonl)

0.1.12 从欢迎页继续已就绪的空会话时只需确认当前状态与整棵历史。同一进程依次测试欢迎页「＋」、显式独立新建、欢迎页「＋」，宿主计时分别为 1 ms、5,977 ms、0 ms，按整毫秒四舍五入。两次欢迎页操作保留原 ID，独立新建取得新 ID。[本机宿主计时](../../../test-results/new-session-latency/local-candidate.json)

## 独立会话从分配 ID 到第一条模型请求

用 0.1.12 随包的 Pi 1.6.0 和本地回环模型各测三轮。计时从发送 `new_session` 开始。每轮都从已收到回复的会话出发，核对新的 Pi ID、本次权限确认和空历史。模型实际收到的新请求只含新对话的用户标记。

| 配置 | Pi 分配新 ID | 侧栏可确认身份和历史 | 首条消息到达本地模型 |
| --- | ---: | ---: | ---: |
| 最小配置，保留侧栏自带的权限扩展 | 1.2–1.3 ms | 18.3–22.2 ms | 22.2–26.2 ms |
| 最小配置再加载本机的 Windows 沙盒插件 | 0.7–1.1 ms | 2.58–2.67 s | 2.59–2.67 s |
| 日常插件配置 | 0.9–1.1 ms | 3.33–3.75 s | 3.34–3.78 s |

日常配置中，同一 Pi 进程重建会话时串行等待资源重载（732–1,174 ms）和沙盒插件的启动回调（2,488–2,529 ms）。单独加入沙盒插件也能复现约 2.6 秒的等待。上面的毫秒计时包含 RPC、会话检查和本地模型连接，未计入启动编辑器或等待模型生成回复的时间。[日常配置样本](../../../test-results/independent-session-latency/personal-1796020055822/results.json) · [沙盒对照样本](../../../test-results/independent-session-latency/sandbox-only-1796020463080/results.json) · [最小配置样本](../../../test-results/independent-session-latency/minimal-1796020004902/results.json)

## 安装包桌面复测

| 用例 | 操作和结果 |
| --- | --- |
| E2E-38 | 0.1.12 在独立测试配置中，点击到输入框获得焦点、宿主确认可发送为 **11.7 ms**。草稿、文件引用和原 ID 均保留，随后向同一 ID 发送成功。已有对话点击「＋」和空白页显式新建均获得不同的新 ID。 |
| E2E-35 | 对已有对话暂缓真实新建回执，等待时编辑草稿、返回原 ID、重试后打开菜单并发送均通过。 |
| E2E-04 | 重载窗口能恢复已有对话与空会话身份。 |
| E2E-27 | 只读模式阻止改动，切换权限和重载后恢复会话与权限选择。 |

桌面测试用本地模型与隔离的插件配置。0.1.11 在该配置中的同一计时为 31.4 ms，创建了新的 ID，复用断言失败。0.1.12 的 4 个定向桌面用例全部通过。日常配置的 RPC 计时与独立桌面的点击计时分别记录。[0.1.11 点击计时](../../../test-results/e2e/2026-11-30T03-52-18.264Z-Xd7WTz/E2E-38/latency.json) · [0.1.12 点击计时](../../../test-results/e2e/2026-11-30T04-37-50.617Z-rWz2cv/E2E-38/latency.json) · [安装包桌面报告](../../../test-results/e2e/2026-11-30T04-37-50.617Z-rWz2cv/verification.json)

## 回归与验收标准变更

`npm test` 194 项通过，2 项跳过。`npm run test:property` 单独运行 86 项通过。其中 `NEW-EMPTY-P01/P02` 各生成 300 组输入，覆盖重复点击、缺少确认字段、其他分支和读取期间的消息或断连。类型检查、lint、格式及文档检查通过。[集成红测](../../../test-results/new-session-latency/blank-red.log) · [完整测试](../../../test-results/new-session-latency/release-suite.log) · [属性测试](../../../test-results/new-session-latency/release-property.log)

顶栏「＋」现在依据 Pi 确认的会话状态选择继续草稿或独立新建，「更多 → 新建独立会话」始终请求新 ID。E2E-35 从已有一轮对话的会话开始，保留对真实新建等待、返回和迟到回执的检查。[会话契约](spec.md) · [等待与返回的桌面步骤](../../../test-results/e2e/2026-11-30T04-37-50.617Z-rWz2cv/E2E-35/steps.json)
