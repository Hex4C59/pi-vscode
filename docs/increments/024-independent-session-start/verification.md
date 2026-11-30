# 独立会话首条消息验收

Windows x64、VSCodium 1.143.17232、Node 24.22.1、随包 Pi 1.6.0。日常配置已列出 `hex4c59.pi-vscode@0.1.13`。最终安装包为 `out/pi-vscode-0.1.13.vsix`，SHA-256 为 `f78eb5cbcb63cc5ab8db7dc09299838ad7aef0ad7bfef0422511c22764fe79af`。[安装记录](../../../test-results/024/installed.log)

个人插件同步更新为 `@hex4c59/pi-ext-sandbox@0.3.1` 和 `@hex4c59/pi-ext-copilot-auto@0.1.5`。同步前的原文件保留在 `test-results/024/originals/`。[插件安装记录](../../../test-results/024/plugin-install.log)

## 从已有对话新建

用日常插件配置、真实的 `new_session` 和本地回环模型各跑三轮。每轮都从已收到回复的会话出发，核对新 ID、空历史和本次权限确认，模型首请求只含新对话。

| 版本 | 首条消息到达模型 | 首个工具实际执行 |
| --- | ---: | ---: |
| 0.1.12 | 3,340–3,780 ms | 未提供 |
| 0.1.13 首轮 | 2,429 ms | 4,932 ms |
| 0.1.13 后续两轮 | 118–121 ms | 2,588–2,653 ms |
| 0.1.13 加入目录快照后三轮，含冷启动首轮 | **103–115 ms** | 2,516–2,576 ms |

0.1.12 的耗时主要来自资源重载中的同步网络请求和沙盒会话初始化。目录复用消除了重载期间等待 Copilot 模型清单的时间；沙盒自检改为与首条模型请求并行后，工具仍等到本次自检成功才执行。[优化前样本](../../../test-results/independent-session-latency/personal-1796020055822/results.json) · [优化后样本](../../../test-results/independent-session-latency/personal-1796026867154/results.json)

首个工具约 2.5 秒，是本次新建的 Windows 沙盒自检真实耗时。测试让模型在自检尚未完成时请求读取 `proof.txt`，读取内容必须等于刚创建的新会话 ID，证明工具没有越过本次检查，也没有误用上一会话结果。

目录快照保存在 Pi 配置目录的 `cache/copilot-auto/<身份摘要>.json`，只含端点、模型描述、身份摘要和保存时间，不含令牌。有效期仍为五分钟；身份变化、主动刷新和过期都会重新获取。

## 安装包回归

最终 VSIX 的 4 个定向桌面场景全部通过：等待期间写草稿和返回、欢迎页复用空会话、重载恢复身份，以及只读模式在新建和重载后仍生效。[桌面报告](../../../test-results/e2e/2026-11-30T08-22-32.001Z-bPZwvl/verification.json) · [运行日志](../../../test-results/024/final-desktop.log)

全量 `npm test` 194 项通过、2 项跳过；`npm run test:property` 86 项通过。类型检查、lint、格式和增量文档检查通过。插件侧另有 copilot-auto 的 46 项和 sandbox 的 22 项定向用例通过。[完整测试](../../../test-results/024/final-suite.log) · [属性测试](../../../test-results/024/final-property.log) · [插件测试](../../../test-results/024/copilot-tests.log) · [沙盒绿灯](../../../test-results/024/sandbox-source/quality/preflight/green.log)

## 修正记录

- 资源重载曾每轮等待 732–1,174 ms，逐插件计时显示是模型目录拉取。首次尝试只放在进程内存，Pi 重建扩展模块后丢失，冷启动首轮仍为 2.4 秒。增加磁盘快照后首轮才降到 115 ms。[资源分项](../../../test-results/024/factory-profile.log)
- 沙盒测试先在 0.3.0 上复现红测，再实现该会话独享的预检。真实 Pi 1.6.0 与 1.7.0 的 RPC 子进程都验证了首个工具在自检后执行。[沙盒红测](../../../test-results/024/sandbox-source/quality/preflight/red.log) · [真实 RPC](../../../test-results/024/sandbox-source/quality/preflight/rpc.log)
- 一次安装包桌面运行中，E2E-35 的权限菜单偶发超时。单独复跑通过，随后最终包完整复跑 4 项全部通过，保留该次失败记录。[偶发失败](../../../test-results/e2e/2026-11-30T08-13-07.127Z-y0kTmL/E2E-35/steps.json) · [复跑](../../../test-results/024/e2e35-recheck.log)
