# Pi for VS Code

在 VS Code 的 Secondary Side Bar 里使用 Pi 读代码、修改文件、运行命令。侧栏显示流式 Markdown 回复和可展开的工具输入输出。

## 安装与启动

使用 VS Code 1.106 或更新版本，以及在 VS Code 的 `PATH` 中可用的 Node.js 22.19 或更新版本。在扩展面板选择「从 VSIX 安装」，或者按下面的步骤运行开发版本。

1. 运行 `npm ci`，并在 VS Code 中打开此项目。
2. 按 F5。启动项会构建扩展并打开 Extension Development Host。

打开一个受信任的工作区，在命令面板运行 `Pi: 打开侧栏`。模型认证沿用 Pi，可在终端运行 `pi` 后用 `/login` 登录，或在 VS Code 启动环境中提供模型 API 密钥。

输入任务后按 Enter 发送，用 Shift+Enter 换行。「＋ 新会话」会清空聊天记录和模型上下文。顶部「Settings」打开设置页，可查看并切换 Pi 提供的模型与推理档位。候选随当前模型刷新，显示 Pi 确认后的值。输入法组词期间按 Enter 确认组词。

Pi 正在执行工具或流式回复时，输入区显示「插话」和「追加」。插话在本轮工具结束后、下一次模型调用前送达；追加等本轮没有更多工具和插话时处理。输入框上方的队列区显示 Pi 尚未投递的消息。「停止」会先清空队列再中止，未投递的文字回到草稿。

在草稿开头输入 `/`，可按名称或描述查找 Pi 扩展命令。候选标出命令来源，项目命令按 Pi 的项目信任设置加载。用上下键和 Enter 或鼠标补全，草稿中的参数会保留。补全后再按 Enter 或点击「发送」执行。按 Esc 或移开焦点可关闭候选，也可用「＋ 命令」选择并填入命令。执行命令前请先移除草稿中的附件。

在编辑器选中一段代码，点击「＋ 选区」将它加入引用列表。点击 `文件:行号` 回到选中的位置。选区随提问发送添加时的文本，包括当时未保存的修改。

将光标放到有诊断的一行，点击「＋ 诊断」。只有一条时直接加入草稿，有多条时按错误、警告、信息、提示排列供选择。展开引用可核对原始消息和添加时的整行代码，包括未保存的修改。随后修复代码也会保留这份快照。每条诊断的消息与代码合计最多 32 KiB。

在草稿开头或空白后输入 `@`，再输入文件名或相对路径的一部分。用上下键和 Enter 或鼠标选择文件，按 Esc 关闭候选。`@` 文件随提问发送读盘时的 UTF-8 文本。文件和选区每项最多 32 KiB。

点击「＋ 图片」可选择工作区内外的本地 PNG 或 JPEG。也可以截图后聚焦输入框，按 Ctrl+V（macOS 为 Cmd+V）添加「剪贴板截图」。草稿可带一张最大 5 MiB 的图片，与文件、选区和诊断共用 4 项额度。再次选图或粘贴会替换当前图片，发送前可以移除任一附件。

图片随文字问题发给支持图片的模型。选图使用发送时的磁盘内容，粘贴使用当时取得的截图。图片添加或发送出错时，侧栏提示原因并保留草稿和已有附件，修正后可重试。

输入区的「工具权限」提供三种模式，默认「改动前确认」：

- 「只读工具」只允许 Pi 内置的 `read`、`grep`、`find` 和 `ls`，其余工具返回阻止原因。
- 「改动前确认」允许相同的只读工具，`bash` 和第三方工具在执行前显示工具名及参数，等待「允许」或「拒绝」。通过 Pi 工具管线发起的嵌套调用也按此规则确认。
- 「自动执行」沿用 Pi 的工具配置与扩展行为，不显示工具审批。

模式只能在会话空闲时修改。选择后等待 Pi 重新连接，输入区显示实际生效的模式；会话身份、历史、模型与推理档位保留。选择按当前工作区保存，重开侧栏或重载窗口后继续使用。

「改动前确认」模式下，Pi 的内置 `edit` 和 `write` 会在侧栏等待确认。点击「查看 Diff」可以在 VS Code 预览改动，点击「允许」才会写入。审阅期间如果原文件在磁盘上发生变化，原批准会失效。Pi 会按最新内容重新生成预览，原编辑匹配失效时会报告原因并保留磁盘上的内容。

工具权限作用于侧栏 Pi 的工具调用。Pi 项目信任仍负责扩展是否加载，第三方扩展自身直接执行的文件与进程操作遵循 Pi 的运行方式。

Pi 默认以工作区第一个文件夹为工作目录，使用已配置的 Pi 模型、工具和扩展。文件、选区和诊断都引用这个文件夹内的内容。收起再打开侧栏可恢复本窗口的会话、草稿和附件。整窗重载后，Pi 重新启动并接续会话，草稿文字保留，附件需重新添加。

## 开发验证

- `npm run lint` 用 ESLint 检查源码、测试和构建脚本。扩展源码还会检查漏处理的 Promise，宿主与侧栏的消息入口会检查漏写的分支。
    - `npm run format:check` 检查排版，`npm run format` 用 Prettier 整理代码、样式和配置文件。命名、导入和注释约定见 `AGENTS.md`。
- `npm run check` 检查扩展类型。
- `npm test` 用 Vitest 运行 RPC 和会话集成测试以及 JSONL 分帧属性测试。
- `npm run test:property` 单跑属性测试。用失败输出中的 `seed` 和 `path` 设置 `FC_SEED` 和 `FC_PATH`，即可重放反例。
- `npm run test:e2e` 启动真实桌面编辑器和 Pi CLI，由回环地址上的模拟模型提供响应。每条用例单独创建工作区和配置，无需模型账号。用 `-t` 后接用例 ID 或正则可只跑相关路径。

运行桌面用例时，`PI_E2E_EDITOR` 指向桌面程序的可执行文件。`PI_E2E_CLI` 指向同一安装的命令行入口，默认 `code`，用于查询版本和安装 VSIX。以下是 Linux 上的常见 VS Code 路径。VSCodium 用户应换成对应的桌面程序路径，并设置 `PI_E2E_CLI=codium`。

注意 `codium` 命令本身是包装脚本：它设 `ELECTRON_RUN_AS_NODE=1` 走 CLI，把窗口请求转给已运行的实例后立即退出。把它当作 `PI_E2E_EDITOR` 时测试会报「编辑器提前退出 (0)」。当前机器的可用组合是 `PI_E2E_EDITOR=/opt/vscodium-bin/codium` 配 `PI_E2E_CLI=/usr/bin/codium`，包装脚本只用于 CLI 操作。

无图形会话的 Linux 环境可设置 `PI_E2E_OZONE_PLATFORM=headless`，测试会使用 1280×800 的虚拟屏幕。也可通过 `xvfb-run -a npm run test:e2e` 启动测试。X11 环境可设置 `PI_E2E_OZONE_PLATFORM=x11`。

```sh
PI_E2E_EDITOR=/usr/share/code/code npm run test:e2e
PI_E2E_EDITOR=/usr/share/code/code npm run test:e2e -- -t 'E2E-01|E2E-03'
PI_E2E_EDITOR=/usr/share/code/code PI_E2E_OZONE_PLATFORM=headless npm run test:e2e
```

验证安装包时，先用 `vsce` 打包当前工作区，再指定产物。每条用例都会把 VSIX 装入独立的扩展目录。

```sh
npm exec --yes --package @vscode/vsce -- vsce package --out out/pi-vscode-0.0.1.vsix
PI_E2E_EDITOR=/usr/share/code/code PI_E2E_VSIX=out/pi-vscode-0.0.1.vsix npm run test:e2e
```

每次运行会打印 `test-results/e2e/<运行目录>/verification.json` 的路径。报告包含 Git SHA、未提交改动标记、环境、用例与步骤结果。VSIX 模式记录包的 SHA-256，工作区 SHA 表示本次验证所在的检出版本。失败步骤的日志与可用截图保存在同一运行目录。每条用例结束时保存 `screen.png`，失败时另有 `desktop.log` 和 `failure.png`。用 `PI_E2E_INJECT_FAILURE=1` 配合 `-t E2E-01` 可以检查失败留证。未执行桌面用例时，可用 `npm run test:e2e -- --record-none` 记录 `none`。

按 `docs/verification/reliability-checklist.md` 选择 E2E，用户路径见 `docs/verification/feature-map.md`。Pi 可用 `/skill:verify-pi-vscode` 加载验证流程。
