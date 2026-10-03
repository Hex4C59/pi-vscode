# WI-091 — 供应商模型管理

[English](2026-10-04-wi-091-provider-models.md) | 中文

- 翻译状态：Machine Draft
- 权威原文：[2026-10-04-wi-091-provider-models.md](2026-10-04-wi-091-provider-models.md)
- 原文版本：Uncommitted baseline
- 最近同步：2026-10-04
- Type: Discussion
- Status: Active
- Created: 2026-10-04
- Authority: Prepare 提案与源码阅读证据，不是实施批准或运行时验证
- Related: [ACTIVE](../../ACTIVE.md)、[协作指南](../guides/agent-collaboration.zh.md)、[架构](../architecture/vscode-extension-architecture.md#provider-configuration-and-saved-defaults)

## 请求与授权

维护者要求添加／修改供应商模型、上下文、最大输入长度及逐模型推理强度。这是 PI-GAP-18 切片。单 Agent、WIP=1；初始工作区和暂存区干净。未提交、升级依赖、读取凭证、调用外部模型或修改应用代码。进入 Build 前仍待确认具体提案。PRD 判定：用户可见；实施前须在双语需求和消息契约中描述已确认切片。复用现有端点写入器和公开模型格式拟采用 Gate none、Decision none；独立输入限制仍属未决设计，不能静默视作已批准范围。

## 证据 — 2026-10-04 源码阅读

- [端点写入器](../../src/extension/models/customEndpoints.ts) 当前创建 `models: [{ id }]`；[设置页](../../src/webview/settings/index.tsx) 的 ProviderDetail 只有凭证／删除操作，没有模型编辑器。现有[端点场景](../../src/extension/models/tests/custom-endpoints.spec.ts) 覆盖单模型创建和拒绝行为，不覆盖本功能。
- [依赖声明](../../package.json) 固定 pi-ai／pi-coding-agent 0.86.1；已安装 coding-agent 包也报告 0.86.1。其公开 `node_modules/@earendil-works/pi-coding-agent/docs/models.md` 文档支持供应商 `models` 数组、`contextWindow`（上下文 token）、`maxTokens`（最大输出 token）、`reasoning` 和 `thinkingLevelMap`。已安装 pi-ai `dist/types.d.ts` 的 Model 接口没有独立最大输入 token 属性。这是格式调查，不是任意输入预算已被运行时强制执行的证据。
- 公开模型文档的映射键为 off/minimal/low/medium/high/xhigh/max；省略继承默认（扩展 xhigh/max 默认不支持），字符串映射供应商值，null 标记不支持。不能合并这三种状态或假定每个模型支持所有档位。[ProviderConfig](../../src/extension/models/providerConfig.ts) 已调用公开 `getSupportedThinkingLevels`／`clampThinkingLevel` 生成选择器。
- 只读检查了相邻 pi checkout，提交为 `2b0a123de98318c2ff8069661721ce0c3794c34e`；版本事实以已安装固定包的文档为准。网上搜索及尝试读取官方 GitHub／raw 文档没有返回可用内容，未核实社区方案。不拟修改上游。

## 拟议切片 — 待确认

1. 在自定义供应商详情（含截图中的 hellocode）增加模型列表与添加／编辑入口，支持多个不同 ID，编辑已有模型。保留凭证、其他供应商、其他模型和未知字段，不覆盖整个供应商。第一片不包含内置模型覆盖、删除模型、端点／API 变更、headers、价格及任意请求参数。
2. 添加时填写 ID，编辑显示名称、上下文 token 与最大输出 token；编辑已有模型时身份固定。可选字段空白保持公开默认／继承，不臆造值；token 值须为有限正整数。说明这些值描述配置能力，不能提高服务实际限制。
3. 每个模型可配置推理支持及高级档位映射：继承／不支持／明确供应商值。当前／默认推理选择与能力配置分开，保存后刷新可用档位；须能表示不可关闭推理的模型。映射声明不证明代理接受该值。
4. 不把最大输出标为最大输入。建议第一片展示上下文和输出限制，并解释输入与历史、工具、推理及输出共享上下文。独立强制最大输入设置需要另行确认 token 计数／准入设计；字符数限制或“上下文减输出”不是精确输入限制。
5. 复用宿主验证和现有规范路径锁／事务，仅将无秘密的白名单模型 DTO 跨 Webview 边界传递。通过已有生命周期协调刷新公开模型注册表及默认／实时选择；拒绝不安全的忙碌／过期写入，出错保留未保存表单，不静默重启或重发活动任务。

预计路径：`src/webview/settings/`、i18n、宿主契约／桥接、`src/extension/models/`，只按需调整既有模型／生命周期接缝；双语 PRD／参考契约。不修改相邻仓库，不升级依赖，不合并其他待办。

## 编码前的失败模式与验收

须覆盖：重复／非法 ID；非法或溢出 token 值；不支持档位／丢失继承；现有文件损坏；未知字段／凭证丢失；外部并发写入／锁占用；取消表单；缺少认证；保存已提交但刷新失败；过期目录／默认模型；活动回复被替换；窄布局、键盘／焦点和本地化回归。区分已写入但未刷新与保存被拒绝。

批准后先定义端到端场景再实施：隔离供应商添加两个模型，编辑其一，核对无关／未知配置保留，通过实际固定 pi 公开 API 重载，选择两个模型并观察不同推理档位和 token 元数据。包含拒绝／恢复路径；如需请求值证据使用 loopback 供应商，不调用付费模型。在 ignored 输出目录保留可重复报告及脱敏配置／请求工件。执行 compile／lint、相关仓库检查与 docs:verify。浏览器证据与真实 macOS F5／安装版 VSIX 行为分开；源码阅读或 mock 不构成验收。

## 交接

仅完成调查与提案。待维护者确认切片，尤其“最大输入”指上下文容量还是独立硬输入上限。尚无实施、运行时／宿主验收。
