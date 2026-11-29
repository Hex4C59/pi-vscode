# 功能地图

每条路径从用户动作开始。用例在独立桌面编辑器中运行真实 Pi CLI，本地 HTTP 模型返回固定的 SSE 响应。自动用例在 `tests/e2e/`，工作台选择器集中在 `tests/e2e/workbench.ts`。步骤报告保存在 `test-results/e2e/`。

侧栏的会话标题打开历史，右侧提供改名、新建与设置。`#context-toggle` 在输入框左下角展开选区、诊断、图片和命令入口。下文涉及这些入口时，先展开「＋」菜单再选择对应项。输入区的「模型 · 档位」组合按钮用于就地修改当前会话，验收路径见 E2E-32。

## E2E-01 在辅助侧栏发送选区并修改文件

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 按 Ctrl+Shift+P（macOS 为 Cmd+Shift+P），运行 `Pi: 打开侧栏` | Secondary Side Bar、Pi、会话控件 `#session` | Pi 位于辅助侧栏，会话控件可用且带会话 ID |
| 在资源管理器打开 `fixture.txt`，按 Ctrl+A 或 Cmd+A，点击「＋ 选区」 | 编辑器、`#attach`、`#references`、`#prompt` | 列表显示 `fixture.txt:1`，输入框仍是原文字 |
| 输入 `E2E 修改文件` 后按 Enter | `#prompt` | 实际模型请求含改动描述、行号标签和选中正文 |
| 发起新建或编辑文件 | `#prompt`、`#permission-mode` | 默认确认模式下等待写入前 Diff 审批；只读和自动模式的行为见 E2E-27 |
| 选择「查看 Diff」，审阅后点击「允许」 | `#interaction`、`#write-preview`、只读 Diff、`#write-allow` | Pi 的 `edit` 等待审批。Diff 展示原文与拟写文本，磁盘文件在允许前保持原文 |
| 展开「修改文件」步骤 | `.tool summary`、完成标记 `[data-status="done"]` | 步骤显示目标路径，详情可核对 `edit` 输入输出，磁盘文件变为 `edited through Pi` |
| 等待回复 | `.assistant`、`#prompt`、`#references` | 显示加粗文本和代码块，草稿与引用清空，远程图片不渲染 |

## E2E-02 停止流式回复后继续提问

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 打开 Pi，输入 `E2E 慢速回复` 后按 Enter | `#prompt`、`.assistant`、`#stop` | 可见部分回复和停止按钮，模型仍在流式输出 |
| 点击「停止」 | `#stop`、`.notice` | 页面提示「已停止。」，停止按钮隐藏，本地模型观察到连接取消 |
| 输入 `E2E 下一轮` 后按 Enter | `#prompt`、`.assistant strong` | 获得下一轮的完整回复 |

## E2E-03 重开侧栏并开始新会话

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 发送 `E2E 保留历史`，收到回复后输入 `E2E 未发送草稿` | `#entries`、`#prompt` | 有一轮完整记录和未发送的草稿 |
| 从命令面板运行 `View: Toggle Secondary Side Bar Visibility`，再运行 `Pi: 打开侧栏` | Secondary Side Bar、`#entries`、`#prompt` | 侧栏先隐藏后出现，恢复用户消息、回复和草稿 |
| 点击「＋ 新会话」 | `#new-session`、`#entries`、`#empty` | 旧历史清空，起始页可见，可以继续提问 |

## AC-01 命令选择器随项目信任变化

工作区信任关闭（`security.workspace.trust.enabled: false`），靠独立 Pi 配置的 `defaultProjectTrust` 决定项目扩展是否加载。两条用例用同一份 `.pi/extensions/project.ts`。

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 点击「＋ 命令」，输入 `fixture-project-command` | `#command`、Quick Pick 行 | `defaultProjectTrust: "always"` 时恰好一条：label 为命令名，描述为「项目扩展提供的测试命令」，来源为「项目」 |
| 同上，改用 `defaultProjectTrust: "never"` 启动 | 同一条 Quick Pick | 该名称的条目为 0，筛选框里仍能输入（`llama`、`mcp` 不断言） |

## AC-02 四种对话框重复提交

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 从「＋ 命令」依次选出四条对话框命令，各按一次 Enter | `#command`、`#prompt` | 草稿变成 `/fixture-dialog-<method>`，提交后待答区显示对应标题 |
| 选择、确认直接点答复按钮；文本和多行编辑先填内容再提交；每种连点两次 | `#dialog-fields` 内按钮与输入框 | 侧栏只出现一次对应预设结果，待答区隐藏，草稿清空 |

## AC-04 项目扩展与本地包各返回自己的结果

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 从命令选择器依次选出 `fixture-project-command` 与 `fixture-package-command` 并提交 | `#command`、Quick Pick 的 label／description／detail | 两条各一行：来源分别是「项目」和「用户」，描述与声明一致 |
| 等待命令完成 | `.entry.notice` | 分别显示 `AC-04 项目命令已完成` 和 `AC-04 本地包命令已完成` |

## AC-05 扩展模型调用工具并在钩子中通知

独立 Pi 配置加载 `modelTool.ts`，扩展把 provider `fixture-ext` 指向本机回环模型服务。

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 打开 Settings，在模型下拉框选择扩展模型 | `#settings-open`、`#settings-model-select`、`#settings-model` | 候选里有 `fixture-ext/fixture-tool-model`；选中后确认值为 `fixture-ext/fixture-tool-model` |
| 发送 `AC-05 调用扩展工具`，批准扩展工具 | `#prompt`、`#interaction`、`#tool-allow` | 显示 `fixture_rpc_tool` 及参数，允许后才执行 |
| 等待工具完成 | `.tool`、`.entry.notice`、`.assistant` | 本地模型收到该提问；工具卡片为 `fixture_rpc_tool` 且完成，展开后输出 `AC-05 工具结果`；出现通知 `AC-05 钩子通知`；回复为 `AC-05 固定回复` |

## AC-06 命令失败后继续提问

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 从「＋ 命令」选出 `fixture-error-command` 并提交 | `#command`、`.entry.error` | 错误条目包含 `AC-06 预设失败文本 <fixture-error>` 和来源行 |
| 紧接着输入一条普通提问 | `#prompt`、`prompt_result`、本地模型请求 | 提问被接受，模型收到原文；从提交失败命令到此刻，工作台新增的 error 级通知为 0 |

## E2E-04 窗口重载恢复会话

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 发送一轮提问，等待回复 | `#prompt`、`#session` | 侧栏显示会话标题或「未命名会话」，`#session` 带当前 `data-session-id` |
| 运行 `Developer: Reload Window` 后重新打开侧栏 | Secondary Side Bar、`#entries`、`#session` | 会话 ID 不变，历史与重载前一致，Pi 的 `sessionFile` 仍指向原文件，目录里的会话文件数不变 |
| 新建会话后不发消息就重载 | `#new-session`、`#session` | 重载后仍是这条空会话的 ID，历史为空；再发送提问写入它自己的文件，不接到旧会话 |

## E2E-05 新建后从选择器恢复旧会话

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 在会话 A 发一条消息后点击「＋ 新会话」 | `#new-session`、`#entries` | 会话 ID 改变、历史清空 |
| 点击会话标题打开选择器 | `#session`、Quick Pick | A 以首条消息或名称出现；选中后 ID、历史和 Pi 的 `sessionFile` 回到 A |
| 在恢复的会话继续提问 | `#prompt` | 新内容写入 A 的会话文件，不新建文件 |

## E2E-06 切换会话后写入目标文件

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 准备 A、B 两条历史不同的会话 | `#new-session`、`#prompt` | 当前停留在 B，侧栏只显示 B 的文本 |
| 从选择器切到 A | `#session`、Quick Pick | 标题、会话 ID 和记录都变成 A，B 的文本不出现 |
| 切换后发送提问 | `#prompt` | A 的会话文件更新，B 的文件内容不变 |

## E2E-07 扩展取消切换时保留当前会话

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 加载在 `session_before_switch` 里取消 `resume` 的扩展，从 B 选择 A | `#session`、Quick Pick、测试扩展标记文件 | 侧栏仍是 B 的标题、ID 和历史，Pi 的 `sessionFile` 未变；工作台没有新增未处理异常通知 |
| 继续发送提问 | `#prompt` | 内容写入 B 的会话文件 |

## E2E-08 改名同步三处

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 点击「改名」，输入新名称并提交 | `#rename-session`、输入框 | 侧栏标题、选择器 label 和会话文件里的 `session_info` 都是新名称，会话 ID 与文件不变 |
| 再次打开改名，取消或提交空白 | `#rename-session`、输入框 | 标题、选择器与会话文件都不变 |

## E2E-09 Pi 扩展命令切换后跟随

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 加载注册切换命令的扩展，在 B 中运行该命令 | `#command`、Quick Pick、`#session` | 命令结算后侧栏标题、ID 和历史变成命令切到的 A |
| 继续发送提问 | `#prompt` | 内容写入 A 的会话文件 |

## E2E-11 原会话文件缺失时给出说明

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 记下会话文件路径，删除该文件后重载窗口 | `#session`、`.entry.notice` | 侧栏接续最近的可读会话，出现「原会话文件不可用」的说明；会话 ID 与 Pi 的 `get_state` 一致 |
| 继续发送提问 | `#prompt` | 内容写入新会话文件，工作台没有新增未处理异常通知 |

## E2E-12 在设置页管理用户级和项目级 Pi 插件

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 连接后打开 Settings | `#settings-open`、`#settings`、`.plugin-row` | 清单来自 Pi 的用户级与当前项目级 `packages` 配置，每项显示来源和作用域；页面不再出现模型或档位下拉框 |
| 把侧栏调到 280、320、400 px | `.settings-section-heading`、`.plugin-install`、`.plugin-row` | 工具栏、来源输入和插件行不横向溢出，长来源和路径可换行 |
| 输入本地插件路径，选择「用户」并安装 | `#plugin-source`、`#plugin-scope`、`#plugin-install` | 清单出现该用户级插件；用户级 `settings.json` 的 `packages` 记录 Pi 归一化后的来源 |
| 移除项目级插件 | `.plugin-row .plugin-remove` | 只从当前项目的 `.pi/settings.json` 移除，用户级设置保持不变 |
| 移除刚安装的用户级本地插件 | `.plugin-row .plugin-remove` | 按作用域基准目录还原来源后移除，清单和用户级设置都不再包含它 |
| 点击「更新全部」，再返回对话 | `#plugins-update`、`#settings-back`、`#composer` | 更新完成后保留剩余清单，返回后输入区可用 |

## E2E-13 提交后编辑草稿

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 提交会等待选择提示的扩展命令 | `#command`、`#prompt` | Pi 正在等待提示回答，提问回执尚未返回 |
| 提示期间改草稿再改回原文 | `#prompt` | 版本推进，文本回到提交值 |
| 回答提示 | `#dialog-fields button`、`#prompt` | 命令完成、提示关闭；草稿仍保留提交原文，不被接受回执清空 |

## E2E-14 拒绝覆盖和新建，批准后创建文件

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 发起覆盖并打开 Diff，点击「拒绝」 | `#write-preview`、`#write-deny` | Diff 显示原文与拟写文本。原文件保留，工具结果显示拒绝原因 |
| 发起新建并拒绝 | 审批卡，Diff 的原文为空 | 目标与父目录保持不存在 |
| 再发起新建并允许 | `#write-allow` | Pi 创建文件，实际内容与预览一致 |

## E2E-15 重开后恢复审批，文件变化后重新确认

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| `edit` 等待时收起再打开侧栏 | `#interaction[data-approval-id]` | 同一请求仍可打开 Diff |
| 在磁盘改动原文件，然后批准原预览 | `#write-allow`、新的 `data-approval-id` | 保留外部改动，显示「文件已变化」和更新后的 Diff，第二次批准才写入 |
| 删除 `edit` 要匹配的原文，再批准原预览 | 工具卡失败标记 | Pi 报告匹配失败，磁盘保留外部改动 |

## E2E-16 停止等待审批的轮次

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 审批等待时点击「停止」 | `#stop`、`#interaction` | 关闭审批并提示已停止，磁盘内容保持原样 |
| 发出下一条提问 | `#prompt`、`.assistant` | Pi 回复新提问 |

## E2E-17 用 `@` 引用文件并批准编辑

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 在句中输入 `@` 查询，按上下键和 Enter 选中文件 | `#prompt`、`#file-candidates`、`#references` | 高亮随方向键移动。选中后只替换查询，保留两侧文字和光标位置，模型尚未收到提问 |
| 按 Esc 关闭候选，继续输入后用鼠标选中另一文件，再移除它 | `#file-candidates`、`#references` | 只剩第一个文件引用 |
| 更新并保存引用文件，再提交问题 | `#send`、`model-request.json` | 模型收到问题、保留的相对路径和最新文本。成功回执清空未再编辑的草稿与引用 |
| 查看 Diff 并批准编辑 | `#write-preview`、`#write-allow` | 批准前磁盘保留原文，批准后与预览一致 |

## E2E-18 在多根工作区恢复引用并重试

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 搜索在两个工作区根目录都存在的文件 | `#file-candidates` | 候选只有 Pi 根目录中的文件 |
| 选中文件后删除它，再点击发送 | `#prompt-error`、`#prompt`、`#references` | 错误显示相对路径，草稿与引用保留，模型没有收到请求 |
| 收起重开侧栏，重建文件并重试 | `#references`、`model-request.json` | 恢复同一份草稿与引用。重试使用重建后的文件文本，接受后两者清空 |
| 再选一次文件并重载窗口 | `#prompt`、`#references` | 草稿文字恢复，文件需重新选择 |

## E2E-19 跳转到选区并与文件一起发送

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 在编辑器修改两行且保留为未保存状态，选中后点「＋ 选区」 | 编辑器、`#attach`、`#references` | 显示 `selected.txt:2-3`，草稿原文保留 |
| 在另一根目录的文档中尝试添加，然后点击原选区引用 | 工作台通知、引用按钮、编辑器状态栏 | 其他根的选区被拒绝。点击标签回到原文件并选中记录的范围 |
| 编辑选区后再次添加，再移除第二份选区并添加 `@` 文件 | `#references`、`#file-candidates` | 第一份选区仍在文件引用之前 |
| 删除引用文件后发送，收起重开侧栏 | `#prompt-error`、`#prompt`、`#references` | 显示文件读取错误，模型没有请求，重开后两项引用与草稿可用 |
| 重建文件并再次发送，随后重新选择引用并重载窗口 | `model-request.json`、`#prompt`、`#references` | 模型收到添加时的未保存选区与重建后的文件正文，接受后草稿与引用清空。重载后保留重新输入的草稿文字 |

## E2E-20 补全扩展命令并应答 Pi 对话框

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 在开头输入 `/`，再按 Shift+Enter | `#prompt`、`#command-candidates` | 列出 Pi 发现的扩展命令，换行写入草稿后收起候选 |
| 输入 `/FiXtUrE-DIALOG`，用上下键移动高亮并按 Esc | `#command-candidates [role="option"]` | 匹配四条项目命令，上下键移动高亮，Esc 收起列表并保留草稿 |
| 输入 `/确认提示`，用鼠标选中候选 | `#command-candidates`、`#prompt` | 候选含命令名、描述和项目来源。点击后草稿为 `/fixture-dialog-confirm` |
| 将光标移到 `/选择提示Z 原样参数` 的 `Z` 前，再按 Enter | `#prompt`、`#command-candidates` | 用光标前的词筛选。补全完整命令名为 `/fixture-dialog-select`，参数原样保留，焦点和光标回到命令名后 |
| 再按 Enter，回答 Pi 的选择提示 | `#interaction`、`.entry.notice`、`prompt_result` | 提交后出现选择提示。回答后 Pi 显示结果，匹配回执清空草稿 |

## E2E-21 拒绝信任后仍可普通提问

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 以 `defaultProjectTrust: "never"` 启动，在草稿开头输入 `/选择提示` | `#command-candidates`、候选区的状态文本 | 候选为空，显示「没有匹配的命令」 |
| 点击记录区，再输入「请解释路径 /workspace」并按 Enter | `#prompt`、回环模型请求 | 失焦时列表关闭，句中斜杠作为普通文本完整送达模型 |

## E2E-22 选择、替换和发送图片

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 输入文字并用「＋ 图片」选择工作区外的图片，再打开选择器并取消 | `#attach-image`、工作台文件选择器、`#references` | 图片卡片显示缩略图和文件名。取消后卡片和草稿保留 |
| 选择另一张图片和一个 `@` 文件，保存新的图片内容后发送 | `#references`、`#send`、`model-request.json` | 第二张图替换第一张，缩略图随新图刷新。真实 Pi 将问题、文件正文和当前图片字节及 MIME 送达回环模型。成功回执清空草稿和附件 |
| 再次选择图片，移除后发出文字问题 | `#references`、`model-request.json` | 只能看到保留的附件，模型收到纯文字问题 |

## E2E-23 修正图片发送失败并恢复草稿

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 用文本模型发送图片问题 | `#prompt-error`、`#prompt`、`#references` | 提示切换模型或移除图片，草稿和附件保留，模型未收到请求 |
| 在 Settings 切到图片模型，删除已选文件后重试 | `#settings-model`、`#prompt-error` | 错误指明文件名和读取原因，草稿和附件保留，模型未收到请求 |
| 重开侧栏，恢复原文件后发送 | `#references`、`model-request.json` | 同一宿主恢复附件，页面重新取回缩略图，重试送达原问题与图片并清空草稿 |
| 重新输入文字并选择图片，整窗重载 | `#prompt`、`#references` | 恢复草稿文字，可重新选择图片 |

## E2E-24 粘贴截图并从发送失败恢复
| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 在输入框粘贴文字，再粘贴两张截图 | `#prompt`、`#references` | 文字进入草稿。截图显示为缩略图卡片，标签为「剪贴板截图」，后一张替换前一张 |
| 添加 `@fixture` 并用文本模型发送，再收起和重开侧栏 | `#file-candidates`、`#prompt-error`、`#references` | 提示模型能力。回环模型未收到请求，重开后草稿和两项附件都在，截图缩略图重新取回 |
| 切换到图片模型并重新发送 | `#settings-model`、`model-request.json` | 真实 Pi 发送问题、文件正文，以及与浏览器粘贴事件一致的图片字节和 MIME。成功回执清空草稿和附件 |
| 整窗重载后重新粘贴，通过「＋ 图片」替换，再粘贴和移除 | `#prompt`、`#attach-image`、`#references` | 恢复文字，可重新粘贴。文件和截图共用同一位置，移除后图片卡片消失 |

## E2E-25 运行中插话、追加与停止全部

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 发送会持续流式输出的提问，输入后续要求并选「追加」 | `#prompt`、`#mode-follow-up`、`#queue` | 队列区显示这条并标为追加，本轮仍在运行，停止按钮可见 |
| 点击「停止」 | `#stop`、`#queue`、`#prompt` | 队列区清空，追加文字回到草稿。Pi 先收到 `clear_queue` 再收到 `abort` |
| 再次发送同一提问，在流式回复中选「插话」并提交 | `#mode-steer`、`#queue` | 队列区标为插话。本轮结束后，Pi 的下一次模型请求包含这段文字 |

## E2E-26 确认 Shell、扩展工具与嵌套调用

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 在默认确认模式请求 Shell 写入，再拒绝 | `#permission-applied`、`#tool-deny` | 显示工具名和参数，拒绝前后目标文件都不存在 |
| 再次请求，收起重开侧栏，然后允许 | `#interaction[data-approval-id]`、`#tool-allow` | 恢复同一审批，批准后才出现命令生成的文件 |
| 请求第三方工具，先停止，再重试并允许 | `#stop`、`#tool-allow` | 作者的只读提示不跳过审批；停止不产生文件，重试批准后产生文件 |
| 同一模型消息有两个工具，批准第一个，在第二个审批时停止 | `#tool-allow`、`#stop` | 已批准但未执行的同批工具也不产生文件 |
| 批准会发起嵌套 bash 的扩展工具，然后拒绝子调用 | `#interaction`、`#tool-deny` | 子调用再次请求批准；外层工具返回子调用失败信息，磁盘无嵌套命令的副作用 |

## E2E-27 切换权限后保留会话，重载保留选择

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 空会话切换到只读，再请求读取文件 | `#permission-mode`、`#permission-applied`、`#session` | 新模式经 Pi 确认后生效，会话 ID 不变，内置 read 成功 |
| 分别请求 edit、bash 和第三方工具 | 工具卡片、实际磁盘文件 | 三者均失败并说明只读限制，没有写入副作用 |
| 切到自动执行，再运行相同三类操作 | `#permission-mode`、工具卡片 | 同一会话与历史保留，不出现审批，文件与命令结果正确 |
| 重载窗口并重开侧栏，再切回确认 | `#permission-applied`、`#entries`、`#session` | 恢复自动模式、原会话和历史，仍可切回确认 |

空会话首次提问前的模型与推理档位恢复另由真实 Pi 用例 `PERMISSION-07` 验证；落盘后的身份与历史由 `PERMISSION-08` 验证。

## E2E-28 引用未保存代码上的 TypeScript 诊断

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 在工作区文件中制造未保存的类型错误，将光标放在该行，点击「＋ 诊断」并展开引用 | `#attach-diagnostic`、`#references details` | 预览显示相对路径、行号、中文等级、完整消息和未保存代码 |
| 添加 `@` 文件后让该文件读取失败，再恢复文件并重试 | `#prompt-error`、`#references`、回环模型请求 | 失败时保留草稿和诊断。重试的模型请求按添加顺序包含诊断快照和当前文件正文 |
| 从另一份混合草稿中移除诊断再发送 | 引用移除按钮、回环模型请求 | 模型收到该轮问题和保留的文件正文 |

## E2E-29 选择混合诊断并逐一发送四种等级

桌面测试提供方在同一行按逆序报告四种诊断。原生选择器按错误、警告、信息、提示排列，每项显示位置和同一条原始消息。用户选中最后一项时，草稿只加入提示。随后在四个各有一条诊断的行上分别添加、展开和发送，在回环模型的四次请求里逐一核对 `Error`、`Warning`、`Information`、`Hint`。

## E2E-30 深浅主题下的窄侧栏布局和输入操作

在工作台分别选择 Dark Modern 和 Light Modern，拖动分隔线到 280、320、400 像素。核对空态、输入区底部位置、水平溢出，以及页面根层不可纵向滚动。使用鼠标、Escape 和 Enter 操作添加菜单，从设置页返回后发送并核对回复。最后只滚动长会话记录，确认输入区仍在视口底部。各主题保存工作台全图和侧栏裁图。

## E2E-31 在窄侧栏回看执行记录并定位失败

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 在会话选择器打开「修复深色主题的标题对比度」，将侧栏调到 280 px | `#session`、`#conversation` | 单步 `git status --short`、助手说明和最终回复可直接阅读 |
| 查看说明之后的执行摘要 | `details.execution-group > summary` | 相邻四步共用一个默认收起的摘要，显示「4 步」「1 步失败」 |
| 展开组，再逐一打开步骤 | `.execution-group details.tool > summary`、步骤内的 `pre` | 按原序出现 bash、edit、write、bash，可核对命令、路径、执行状态、原始参数与输出。首步失败输出为「标题对比度不足：3.2 < 4.5」 |
| 收起当前步骤和组 | `#entries`、组摘要 | 回到摘要与最终回复。280 px 下展开和收起时侧栏均无横向溢出 |

实时运行中的当前命令另由组件用例 `EXEC-02` 核对。安装包、桌面步骤报告及收起、展开、失败明细截图见[增量 015 验收记录](../increments/015-execution-view/verification.md)。

## E2E-32 在输入区切换当前会话的模型与档位

新版验收路径对应 `tests/e2e/sidebarSettings.test.ts`。先准备带引用的文字草稿，记下当前会话 ID。

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 分别在 280、400、640 px 侧栏宽度下打开组合按钮，再按 Esc | `#model-effort-trigger`、`#model-popover`、`#model-current` | 面板相对模型按钮定位。候选默认收起，此时面板宽度不超过 248 px，高度小于 90 px。顶部显示档位，中间居中显示模型名，底部是紧凑三色滑块。面板位于视口内，页面无横向溢出。≤320 px 时入口只显示模型名，面板内仍可读到档位。Esc 关闭面板 |
| 再次打开面板，点击标题，在同 ID 的候选中选择指定提供方 | `#model-current`、`#model-list`、候选的 `data-provider` 和 `data-model-id` | 列表展开并区分提供方。选中后面板关闭，Pi 记录完整的 `(provider, id)`。再次打开时刻度对应新模型 |
| 拖动滑块经过若干刻度，停在不同于原值的档位，然后松手 | `#thinking-slider`、档位文字、设置请求与 Pi 记录 | 手柄和三色渐变填充跟随拖动，文字显示预览档位。松手前设置请求为零，松手后只有一次提交，组合按钮显示 Pi 确认的档位 |
| 用 Tab、Shift+Tab 和 Enter 展开标题并选定模型，再次打开并聚焦滑块 | 标题、候选按钮、`#thinking-slider` | 方向键逐档调整，Home 选首档，End 选末档。页内操作保留草稿、附件和会话 ID，回环模型收到的提问数为零 |
| 切到最高档再退一档，启用「减少动态效果」后重试 | 三色轨道、刻度、手柄、档位文字 | 默认仅最高档有流动高光。启用减少动态效果后高光动画与滑块过渡关闭，静态刻度、位置和文字仍可辨认 |

新版验收证据待补。旧版运行记录见[016 验收记录](../increments/016-composer-model-picker/verification.md)。

模型变更与档位变更的 Pi 记录由 E2E-32 核对；重开侧栏和切回旧会话的旧版验收记录保留在[016 验收记录](../increments/016-composer-model-picker/verification.md)。

## E2E-33 从编辑器标题栏用 Pi 图标打开侧栏

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 打开任意文件并收起辅助侧栏 | 编辑器标题栏、Secondary Side Bar | 标题栏保留一个无文字的 Pi 图标按钮 |
| 点击 Pi 图标 | `Pi: 打开侧栏`、Secondary Side Bar | 辅助侧栏重新打开，原会话继续可用 |
