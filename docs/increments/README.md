# 增量索引

| 编号 | Slug | 状态 | 描述 |
| :--- | :--- | :--- | :--- |
| 001 | pi-extension-rpc | done | 在侧栏运行第三方 Pi 扩展命令，支持对话框应答和启动超时后的原生终端入口。 |
| 002 | session-core-persistence | done | 提取会话核心，支持 Pi 持久会话的新建、改名、恢复与切换。 |
| 003 | react-sidebar | done | 用 React 重建侧栏，迁移会话操作，接入模型与推理档位设置。 |
| 004 | write-approval | done | 在侧栏批准或拒绝 Pi 的文件写入，并在 VS Code 查看写入前 Diff。 |
| 005 | sidebar-file-references | done | 在侧栏用 `@` 引用工作区文本文件，随提问发送已保存的内容。 |
| 006 | editor-selection-references | done | 用「＋ 选区」引用编辑器选中的代码，支持跳转并与 `@` 文件一起发送。 |
| 007 | slash-command-completion | done | 在输入框开头用 `/` 搜索和补全 Pi 扩展命令。 |
| 008 | image-attachments | done | 选择一张本地图片，作为附件随问题发给 Pi。 |
| 009 | clipboard-screenshots | done | 在侧栏输入框粘贴截图，作为图片附件随问题发送。 |
| 010 | queue-and-steering | done | 运行中插话与追加排队，显示 Pi 的队列并在停止时取回未投递内容。 |
| 011 | tool-permissions | done | 只读、改动前确认与自动执行，空闲切换后接续同一会话。 |
| 012 | editor-diagnostic-references | done | 从光标所在行选择错误、警告、信息或提示，将诊断原文和添加时的代码随提问发送。 |
| 013 | pr-observation | done | 在 PR 更新时检查候选提交并汇总观察结果。 |
| 014 | sidebar-redesign | done | 重设计会话栏、对话与输入区，整合上下文菜单并适配窄栏。 |
| 015 | execution-view | done | 相邻工具调用合并为执行记录，收起时看进度和失败数，展开后逐步排查。 |
| 016 | composer-model-picker | in-progress | 从模型按钮打开紧凑浮窗，展开标题切换会话模型，拖动三色滑块预览档位并在松手时提交，保留草稿和附件。 |
| 017 | image-preview | done | 图片附件在引用区显示为缩略图卡片，支持展开、收起和移除，页面重开后重新取预览。 |
| 018 | plugin-settings | done | 在侧栏设置中管理 Pi 插件包，支持查看、安装、移除和更新，并移除重复的模型设置。 |
| 019 | plugin-runtime | done | 应用插件变更并在侧栏显示状态和文本组件。 |
| 020 | sidebar-v2 | done | 在实际插件中实现 V2 会话栏、记录、输入和设置。 |
| 021 | response-code-blocks | done | 助手回复中的代码片段提供语法高亮、完整复制和长片段预览。 |
| 022 | copilot-conversation | done | 按参考截图调整 Pi 的会话标题、记录与输入栏。 |
| 023 | ready-empty-session | done | 顶栏「＋」复用已确认的空会话并聚焦草稿，「更多」可新建独立会话。 |
| 024 | independent-session-start | done | 独立会话复用模型目录，沙盒预检与首条消息并行。 |
| 025 | architecture-alignment | done | 目标架构瘦身对齐，插件端口进 `session/`，`npm run check` 增加依赖门禁。 |
| 026 | interface-language | done | 中英文界面与用户语言设置。 |
| 027 | pi-permissions | done | 侧栏使用实际加载的 Pi 权限插件。 |
| 028 | assistant-turn | done | 合并多步回复页脚，验证工作区 Bash 的管道退出码。 |

**下一个可用编号：029**

> 状态取值：planned / in-progress / done / abandoned
> `planned` 只有 spec，`in-progress` 是 spec 写了、后续文档按需补齐，`done` 要求三份齐备且代码与验收已完成。
> 新增增量后必须更新本表与本行编号；废弃增量保留行，状态改为 abandoned，编号不复用。
