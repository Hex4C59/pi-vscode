语法与接口备忘：源码注释里不讲的术语都记在这，代码里只写「为什么这么写」。

学到新东西就往这里加，别塞回源码。

## 可选链 `?.`

三种写法，对应三种访问方式：

- `a?.b` —— 点访问
- `a?.[0]` —— 下标访问。必须写成 `?.` 紧跟 `[`，写成 `a?[0]` 是语法错误
- `a?.()` —— 调用

行为：

- 左边是 `undefined` / `null` 时，整条链**短路**，直接返回 `undefined`，后面的属性根本不会被读取
- 短路一直延续到链的结尾，所以 `x?.[0]?.uri.fsPath` 里的 `.fsPath` 也不会执行
- 括号会打断短路：`(x?.[0]).uri` 在 `x` 为空时会抛 TypeError
- 运算符、函数调用、`??` 都是链的边界

等价的 if 写法：

```ts
let cwd: string | undefined;
const folders = vscode.workspace.workspaceFolders;
if (folders && folders[0]) cwd = folders[0].uri.fsPath;
```

## 赋值断言 `!`

```ts
let provider!: SomeProvider;
```

- 告诉编译器「第一次读它之前一定赋过值」，于是类型里不带 `undefined`
- 和 `?` 含义正好相反：`?` 说「可能没有」，`!` 说「一定有」
- 只影响类型检查，不产生任何运行时逻辑
- 只用在 `let` / `var` / 类字段上，不能用在 `const`

不开断言的话，要么声明成 `| undefined` 再到处写 `?.`，要么多一个转发函数来绕开「先创建回调、后创建对象」的顺序问题。

## try / catch（`src/session/chatSession.ts` 中的 `connect()`）

语义：不是「预防错误」，而是**给错误画出逃跑路线**。`try` 里一旦 `throw`，同块剩下的代码立即作废，控制流跳到 `catch`。

```ts
try {
  // 会抛错的代码
} catch (err) {
  // 出错才进这里，err 是被抛出的那个值
} finally {
  // 出不出错都执行，适合清理临时状态
}
```

行为：

- `throw` 是「立即中断当前 try 块」，抛出点之后的语句一行都不执行；`catch` 跑完接着往下执行
- `catch (err)` 的 `err` 只在 `{}` 内部存在；`catch {}` 不写参数也合法
- 单纯包裹不会让错误消失，只是把「往上冒」改成「在这里处理」；`catch` 里再 `throw` 就继续冒

能接住什么：

| 写法 | catch 能否接住 |
|---|---|
| `throw new Error(...)` | ✅ |
| `undefined.foo` 这类运行时 TypeError | ✅ |
| `await somePromise` 被 reject | ✅（await 把 reject 转成 throw） |
| 没 await 的 Promise 被 reject | ❌ 变成 unhandledRejection |
| `setTimeout` / 回调里的 throw | ❌ 已经不在 try 的作用域 |

关键点：`await` 把异步结果拉回同步流程，所以 `try` 才能罩住它。

判断该不该写：只看包住的调用会不会因**外部原因**失败（子进程、文件、网络）。内部调用失败就是 bug，不该兜底。
判断写得对不对：进 `catch` 之后，用户或日志是否知道了发生了什么；`catch {}` 什么都不做就是藏 bug。

## VS Code API

`vscode.workspace.workspaceFolders`

- 当前窗口打开的**工作区根**列表，类型 `readonly WorkspaceFolder[] | undefined`
- 没打开文件夹 → `undefined`
- 多根工作区（`*.code-workspace` 或「将文件夹添加到工作区」）→ 多个根
- 空窗口里把所有文件夹都移除 → `[]`（空数组，不是 `undefined`）
- 它不扫盘，拿到的不是「文件夹里的子文件夹」

`WorkspaceFolder.uri` 与 `Uri.fsPath`

- `uri` 是 `vscode.Uri`，形如 `file:///home/hex4c59/code/pi-vscode`
- `fsPath` 把它换成本地路径字符串 `/home/hex4c59/code/pi-vscode`（Windows 上是 `c:\...`）
- `spawn` 只认字符串路径，所以要 `fsPath`

`ctx.extensionPath`

- 扩展所在目录的绝对路径，就是装着 `package.json` 的那个文件夹
- F5 调试（`.vscode/launch.json` 带 `--extensionDevelopmentPath=${workspaceFolder}`）→ 项目根
- 正式安装 → `~/.vscode/extensions/<publisher>.<name>-<version>/`
- 和 `ctx.extensionUri.fsPath` 等价

`ctx.subscriptions`

- 把 disposable 塞进去，扩展卸载时 VS Code 统一清理
- 忘了塞进去，命令和 provider 在重载扩展后会重复注册

`vscode.window.createTerminal(options)`

- 用 `shellPath` 指定要运行的程序。`shellArgs` 数组中的每项对应一个参数，即使路径带空格也能作为一个参数传入。`cwd` 指定启动目录，`env` 将传入的环境变量应用到终端进程。
- `Terminal.show()` 显示终端，`Terminal.dispose()` 关闭终端。`isTransient: true` 让 VS Code 的终端持久化功能在重开窗口时跳过此终端。
- `src/host/vscode/piTerminal.ts` 将终端加入扩展的 `subscriptions`，在扩展停用时释放。

`PiChatViewProvider.viewType`

- 注册 webview 和 `package.json` 里 `views` 声明之间的对应关系，两边字符串必须一致

## CLI 入口与新进程

- `package.json` 的 `bin.pi` 指向 `dist/bundle/cli.js`，就是终端里敲 `pi` 命令时跑的那个文件
- `src/host/pi/piLauncher.ts` 读随包清单取 `bin.pi`，包内目录调整时不用改代码；以绝对路径启动等价于敲 `pi`
- `PiRpc` 以工作区为子进程的当前目录，但 CLI 位于扩展的依赖目录。因此它用绝对路径启动。

## `--continue`、`--session` 与 `--session-id`

- 三个参数都在启动时决定这次 Pi 进程接哪一条会话，侧栏用 `SessionTarget` 的三种 `kind` 对应它们。
- `--continue`：接续当前工作目录最近修改的会话；第一次在一个工作区启动、还没有记录时用它。
- `--session <path|id>`：按文件路径或完整/部分会话 ID 打开；`src/host/pi/piLauncher.ts` 只传绝对路径，避开子进程 `cwd` 与宿主不同导致的解析差异。
- `--session-id <id>`：在当前目录使用该 ID 的既有会话，文件还不存在时创建它。新建会话后第一条消息落盘前就重载，靠它保住同一个会话，而不是误接上一条有内容的会话。
- 记住的文件已被删除时，启动器回退到 `--continue`；由 `src/session/chatSession.ts` 在连接后发现 `sessionFile` 不一致，补一条「原会话文件不可用」的通知。

## `SessionManager.list` 与会话目录

- Pi 的会话目录按工作目录分组，路径由 `PI_CODING_AGENT_SESSION_DIR`、`SettingsManager.getSessionDir()` 和默认目录依次决定；相对路径按 Pi 的工作目录解析。
- `SessionManager.list(cwd, sessionDir?)` 返回该工作目录的 `SessionInfo`（名称、首条消息、修改时间等），排序和旧格式迁移由 SDK 负责；直接解析 JSONL 等于重写这些逻辑。
- 宿主只在需要列会话时用到 SDK，所以 `src/host/pi/piSessionHistory.ts` 用 `await import("@earendil-works/pi-coding-agent")` 动态引入；esbuild 把它列为 external，否则打成 CJS 后 SDK 内部的 `import.meta.url` 会变成空值，扩展激活时报路径错误。

## 活跃分支回溯（`get_entries` 与 `leafId`）

- `get_entries` 返回整棵会话树的条目追加顺序和当前叶子 `leafId`。每个条目有 `id` 与 `parentId`，从 `leafId` 沿 `parentId` 走到根、再反转，就是当前分支。
- `src/session/transcript.ts` 只顺着这条链折叠记录；其他分支的条目保留在树里，但不进侧栏。
- `get_messages` 返回的是当前模型上下文，压缩后旧消息会被摘要取代，所以它不适合当侧栏历史。

## `session_before_switch`

- Pi 扩展在切换会话前收到这个事件：`reason` 为 `"new"` 或 `"resume"`，`resume` 时带目标 `targetSessionFile`。
- 处理器返回 `{ cancel: true }` 就能阻止切换；`src/session/chatSession.ts` 只看 `switch_session` 的 `cancelled` 结果，取消时保留当前身份和历史。
- 这个事件只在项目受信任且扩展已加载时才会触发，测试里要用独立的 `defaultProjectTrust: "always"` 配置。

## `workspaceState`

- VS Code 的 `ExtensionContext.workspaceState` 按工作区持久化键值，值要能 JSON 序列化；窗口重载后扩展宿主重新创建，普通字段会丢，它能读回同一个值。
- `src/extension.ts` 用 `pi.session.<folder.uri>` 存 `SessionTarget` 的 JSON，`remember` 回调在每次 `getState` 成功后更新。
- 只存文件路径就无法区分「新建但未落盘」和「文件被删」，所以存整个目标对象。

## `ChildProcess` 的 `exit` 与 `close`

- `exit` 表示子进程已经退出。此时子进程的 stdout 和 stderr 仍可能有数据。`close` 在子进程结束且 stdio 流关闭后触发，带有退出码或终止信号。
- `src/host/pi/piRpc.ts` 在 `close` 时用完整的近期 stderr 生成退出诊断，并完成 `waitForExit()`。启动请求的超时有独立的截止时间，诊断使用截止时已经收到的 stderr 和握手期 UI 方法。

## `path.delimiter` 与 `fs.constants.X_OK`

- `path.delimiter` 是 `PATH` 中各目录之间的分隔符。Linux 和 macOS 用 `:`，Windows 用 `;`。
- `accessSync(file, constants.X_OK)` 用于检查当前进程的执行权限。Windows 上这项检查等价于检查文件是否存在，所以启动器在 Windows 查找 `node.exe`，并在检查权限前确认候选是文件。
- `src/host/pi/piLauncher.ts` 按宿主 `PATH` 顺序查找 Node，将绝对程序路径与参数数组分别交给 RPC 和终端入口。

## JSONL 和类型收窄

- `src/host/pi/piRpc.ts` 按 LF 拆分 Pi 的 stdout。每个完整的行是一条 JSON 记录，输出块的边界不一定和行尾重合。
- `request()` 给命令分配 ID，并记录等待的命令名。响应需要同时匹配 ID 和命令名才结算请求。收到同 ID 的其他命令响应时保留等待项。事件独立转交给会话处理。
- `Extract` 从联合类型中保留满足条件的成员。`Reply<T>` 根据命令名称为不同请求匹配数据类型。
- `ready` 和 `snapshot` 见 `src/chatView.ts`。侧栏收起时 VS Code 可以回收页面，重新加载后页面先发 `ready`，再用宿主给的 `snapshot` 恢复聊天记录。

## `PiRpc`

- `src/host/pi/piRpc.ts` 管一条 Pi 子进程：stdin 写命令、stdout 读记录、stderr 留作诊断。
- 出站有两条独立通道。`request()` 发普通命令，按「ID 且命令名」结算 Promise，可选超时；`respond()` 只写一帧应答，不进 `pending`。扩展弹窗是在普通命令等待期间出现的，走请求队列会互相挡住。
- `dispose()` 先关 stdin 让 Pi 自己收尾，3 秒后才发 `SIGKILL`；`waitForExit()` 等子进程和输出流都关掉，原生终端入口靠它确认工作目录已经交还。
- `startupDetails()` 直接返回握手期的 stderr 和收到的 UI 方法，启动失败诊断用它，不去错误文本里反解。

## `extension_ui_request` 与 `extension_ui_response`

- Pi 扩展要弹窗时在 RPC 流里发 `extension_ui_request`。`id` 区分每次请求，`method` 决定后面带哪些字段：`select` 带 `options`，`confirm` 带 `message`，`input` 带 `placeholder`，`editor` 带 `prefill`；这四种要答复，`notify` 和 `set_editor_text` 不需要。
- 应答用同一个 `id`，字段跟着 method 走：`confirm` 用 `confirmed`，其余三种用 `value`，取消时写 `cancelled: true`。写错的字段 Pi 不会当成答复。
- `src/host/pi/piRpc.ts` 的 `respond()` 只负责把这一帧写进 stdin。谁可以答、能答几次由 `src/session/chatSession.ts` 的 `dialogs` 表决定：`answerDialog()` 领取后立即删除，所以重复提交和未知 ID 都不会写第二帧。

## `PassThrough` 与流式 UTF-8 解码

- `PassThrough` 把写入的字节原样交给读取端。`tests/property/piRpc.test.ts` 用它精确控制进入生产解析器的字节块。
- `readJsonLines()` 调用 `setEncoding("utf8")`，让 Node 保留块末尾尚未收全的字符字节，直到下一块到达。

## `fast-check` 的 `seed` 和 `path`

- `seed` 确定生成输入的顺序，`path` 定位缩减后的输入。`RPC-P01`、`T012` 和 `T037` 从 `FC_SEED` 和 `FC_PATH` 读取这两个值，重放同一个反例。

## 手动结算的 Promise（`tests/property/chatSession.test.ts`）

```ts
function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (error: Error) => void = () => {};
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}
```

- `new Promise(executor)` 的 executor 在构造时同步执行，所以 `resolve` 和 `reject` 在 `new Promise(...)` 返回时已经赋好值。先给它们赋一个空函数，是为了让类型是确定的函数而不是 `undefined`。
- 返回的对象让用例决定何时结算。`await` 一个 `deferred().promise` 会把执行权交回用例，用例可以先把状态推进到想观察的位置，再 `resolve()`。
- 连接结束时必须 `reject` 尚未结算的 Promise。真实 `PiRpc` 在进程退出时也是这样处理等待项的；不这样做，`await` 会永远挂着，测试表现为超时而不是断言失败。

## 侧栏的端口注入（`src/chatView.ts`）

- `PiChatViewProvider` 不再自己 `createPiLauncher`。端口和打开终端的回调都由 `src/extension.ts` 组装后传入，侧栏只负责把页面动作转给会话。
- `canOpenPiTerminal` 由侧栏在发送 `snapshot` 和 `status` 时按 `startupDiagnostic` 是否存在计算，页面只读这个字段决定按钮显隐。这样侧栏的按钮状态只有一个来源。
- `open_pi_terminal` 先在宿主侧 `await session.waitForExit()` 再调终端回调。失败的 RPC 子进程还占着工作目录时启动 Pi，会和它的退出过程抢同一份配置和会话文件。

## pi 事件

- `message_update` 且 `assistantMessageEvent.type === "text_delta"` → 助手文字的增量
- `agent_settled` → 重试、压缩恢复、排队消息都处理完才会发
- `extension_error` 是 Pi 的独立事件。Pi 1.6.0 的 RPC 输出包含 `extensionPath` 和 `event`。`src/host/pi/piAgent.ts` 用 `Extract` 选出带来源字段的端口事件类型，保留输出中的字段。

## `AgentPort` 与连接身份

- `AgentPort.open()` 返回一条 `AgentConnection`。`src/host/pi/piAgent.ts` 在每次打开时创建新的 RPC 子进程，通过进程 IO 异步交付事件。
- `await` 会让出执行权。`src/session/chatSession.ts` 在等待提问回执后，用 `===` 检查保存的连接对象是否仍是当前连接，然后才发送停止请求。断开时由会话通知页面保留草稿并解除发送锁。
- `AgentStartupFailure` 提供结构化的失败类型、stderr 和握手期 UI 方法。Pi 适配在 `get_state` 拒绝或发布进程退出事件前交付这些字段。现有 RPC 错误文本依次包含摘要、可选 UI 方法和 stderr，适配器按此顺序提取 stderr。

## 构造调用里的几种写法

`new ChatSession({ workspace, history, initialTarget, openPort, remember, fileExists })` 用一个选项对象传入会话所需的一切。

1. `new 类名(实参)` —— 构造函数只接收一个对象；新增选项时不用改调用处的参数顺序。
2. `{ workspace, history }` 是对象字面量的**属性简写**，和 `{ workspace: workspace, history: history }` 等价。
3. `openPort: launch && ((target) => createPiAgent(launch("rpc", target)))` —— 箭头函数当属性传递，`this` 不绑定到调用方。
4. `constructor(private readonly session: ChatSession, ...)`（`src/chatView.ts`）—— **构造器参数属性**。TypeScript 会生成同名字段并用实参赋值。

## TypeScript 悬停提示

- 悬停只显示声明上方紧贴的 `/** ... */`，`//` 注释和文件头注释都不会出现在提示里
- 提示里的 `(alias)` 表示符号是通过 `import` 引入的，不是错误

## ESLint 的平面配置与类型感知规则

- `eslint.config.mjs` 的 `files` 决定规则应用到哪些文件。一个文件同时匹配多段配置时，ESLint 按顺序合并它们。
- `projectService` 读取文件所属的 TypeScript 项目配置，为规则提供类型信息。它让 `src/` 的规则识别返回 Promise 的调用，也让侧栏消息入口按联合类型核对 `switch` 分支。

## Electron 的无头屏幕

- `--ozone-platform=headless` 让 Electron 使用虚拟屏幕启动，适用于没有图形会话的 Linux 环境。
- `--ozone-override-screen-size` 的值按 `宽,高` 写，单位是像素。`tests/e2e/desktop.ts` 在无头模式下设置这个参数，给并排打开的编辑区和侧栏留出空间。

## React 挂载（`createRoot` + StrictMode）

**是什么。** React 19 用一个根对象管理整棵界面树：`createRoot(element).render(<App/>)` 取代了 `ReactDOM.render`。

**什么行为。** `StrictMode` 在开发构建里会故意挂载 → 卸载 → 再挂载，用来暴露副作用没有被清理的问题。生产构建没有这次重复。

**对应代码。** `src/webview/main.tsx` 先取一次 `acquireVsCodeApi()`（一个页面只能取一次），再挂载 `<ChatApp>`。`src/webview/chatApp.tsx` 在 effect 里创建页面通道，返回的函数负责解绑；因为 StrictMode 会重跑 effect，宿主必须让重复 `ready` 幂等——`src/host/vscode/chatBridge.ts` 的 `ready` 分支就是为此补发快照而不是重复订阅。

## 按记录 ID 更新

**是什么。** 聊天记录是一维数组，流式回复和工具输出会反复修改同一条。

**什么行为。** 页面用记录 `id` 做 React `key`，reducer 按 `id` 找到原位置替换，而不是追加。这样同一条工具卡在多次更新时保留 DOM，`<details open>` 的展开状态不会被重置。

**对应代码。** `src/webview/sidebarState.ts` 的 `entry` 分支，`src/webview/transcript/transcriptView.tsx` 的 `key={entry.id}`。

## Webview 提问回执绑定到请求

**是什么。** 提问提交后，Pi 的接受结果要回到"发起这次提交的那个页面"。

**什么行为。** 页面发 `prompt { requestId, text, referenceIds }` 并记下提交时的草稿版本。宿主只向发起绑定回 `prompt_result { requestId, accepted, error? }`。页面收到匹配的成功回执、且草稿版本没再变化时才清空文字和引用。失败或迟到的回执保留草稿。

**对应代码。** 页面侧 `sidebarState.ts` 的 `submit` / `prompt_result` 分支，宿主侧 `chatBridge.ts` 的提问回执。

## VS Code 只读文档与 Diff

**是什么。** `TextDocumentContentProvider` 为自定义 URI 提供只读文本，`vscode.diff` 用两个 URI 打开比较编辑器。

**什么行为。** VS Code 按 URI 请求文本。写入审批用同一请求 ID 标记原文和拟写文本，下一次审批有新的 ID 和一对新文档。编辑器按可用宽度选择并排或内联显示。

**对应代码。** `src/host/vscode/changePreview.ts` 注册提供器。从 Webview 收到 `open_write_preview` 后，`src/host/vscode/chatBridge.ts` 只为当前待答项打开比较。

## textarea 的选区与光标

**是什么。** `selectionStart` 和 `selectionEnd` 是输入框选区两端的 UTF-16 偏移。两者相等时表示单点光标，`setSelectionRange` 可以在文字更新后设置光标位置。

**什么行为。** React 的受控输入框会按草稿状态更新文字。选中候选后，`useLayoutEffect` 在文字进入 DOM 后、绘制前恢复光标。候选列表的 `aria-activedescendant` 标出高亮项，键盘焦点仍在输入框里。

**对应代码。** `src/webview/fileReferenceQuery.ts` 从光标前识别 `@` 查询，`src/webview/commandQuery.ts` 记下开头命令名的结束偏移，`src/webview/composer.tsx` 在候选替换后恢复光标。

## CDP 的按键文本

**是什么。** Chromium DevTools Protocol（CDP）的 `Input.dispatchKeyEvent` 可以指定按键和输入字符。

**什么行为。** `rawKeyDown` 触发按键处理。`keyDown` 携带 `text: "\r"` 时，按键的默认行为可以向输入框写入换行。

**对应代码。** `tests/e2e/workbench.ts` 的 `shiftEnter` 让输入框按浏览器默认行为换行。

## VS Code 工作区搜索与实际路径

**是什么。** `RelativePattern` 把搜索模式绑定到指定工作区文件夹。`getWorkspaceFolder` 返回 URI 所属的工作区，`realpath` 把文件路径解析到磁盘上的实际目标。

**什么行为。** 搜索只从 Pi 启动时使用的根目录取候选。发送时重新解析实际路径，确认目标仍在该根目录内，再打开文件读取。绑定用 `AbortController` 取消旧查询，接入层将取消转给 VS Code 的 `CancellationTokenSource`。

**对应代码。** `src/host/vscode/chatView.ts` 调用 VS Code 搜索，`src/host/vscode/attachments.ts` 校验归属、实际路径和文件正文。

## VS Code 的选区和范围

**是什么。** `TextEditor.selection` 有按文档顺序排列的 `start` 和 `end`。行与列从零开始，`end` 指向选中文本之后的位置。

**什么行为。** `TextDocument.getText(selection)` 读取编辑器缓冲区，包含未保存的修改。选到下一行行首时，显示标签的最后一行是实际选中文字的那一行。跳转时 `validateRange` 将记录的位置限制在当前文档范围内，`showTextDocument` 打开文件并选中该范围。

**对应代码。** `src/host/vscode/selection.ts` 捕获文本和坐标，`src/host/vscode/attachments.ts` 签发行号标签，`src/host/vscode/chatView.ts` 打开记录的位置。

## VS Code 的文件选择器

**是什么。** `window.showOpenDialog` 打开由编辑器管理的选择器，返回用户选中的 URI 数组。取消时返回 `undefined`。`Uri.fsPath` 将文件 URI 转成当前平台的路径。

**什么行为。** `defaultUri` 影响起始位置，用户仍可在工作区内外选择。扩展用 `file` URI 和单选配置取得本地图片，后续根据文件内容确认格式。

**对应代码。** `src/host/vscode/chatView.ts` 打开选择器，`src/host/vscode/chatBridge.ts` 将选中图片的标签发回请求页面。

## Pi 的图片输入与 Base64

**是什么。** MIME 标识图片格式。Base64 将文件字节编码成可随 JSON 传输的字符串。

**什么行为。** 扩展从已保存的文件读取字节，按文件头填入 `image/png` 或 `image/jpeg`。Pi 的 `get_state.model.input` 声明当前模型支持的输入类型。支持 `image` 时，`prompt.images` 可随正文携带 MIME 和 Base64 内容。

**对应代码。** `src/host/vscode/attachments.ts` 读取和编码图片，`src/session/chatSession.ts` 检查模型能力，`src/host/pi/piAgent.ts` 收发 RPC。

## 剪贴板事件与 ArrayBuffer

**是什么。** 用户在输入框粘贴时，浏览器通过 `ClipboardEvent.clipboardData` 提供本次粘贴的数据。`File.arrayBuffer()` 返回图片的字节。

**什么行为。** 找到图片文件时，取消这次默认的文本插入并读取图片。只有文本时由浏览器处理。Webview 将 `ArrayBuffer` 传给宿主，宿主验证容量和文件头后保存快照。页面只持久化标签和标识。

**对应代码。** `src/webview/composer.tsx` 接收粘贴事件，`src/webview/chatApp.tsx` 读取并发送图片，`src/host/vscode/chatBridge.ts` 和 `src/host/vscode/attachments.ts` 签发图片引用。

## Pi 的工具来源与只读提示

**是什么。** `pi.getAllTools()` 返回当前工具注册表，`sourceInfo` 说明工具的内置或扩展来源。`annotations.readOnlyHint` 是工具作者提供的行为提示。

**什么行为。** 同名扩展工具可以覆盖内置工具，来源随注册表更新；不能只凭名称或只读提示放行。权限扩展每次调用都查当前来源，并单独识别自己注册的文件工具，避免第三方同名工具跳过审批。

**对应代码。** `src/host/pi/toolPermissions.ts` 的 `session_start` 记录本扩展文件工具的来源，`tool_call` 检查本次实际使用的来源。

## Pi 的工具钩子、嵌套调用与取消

**是什么。** `tool_call` 在工具执行前触发，可返回阻止原因。扩展工具的 `ctx.executeTool()` 通过同一管线发起嵌套调用。`ctx.signal` 是本轮运行的取消信号。

**什么行为。** `ctx.ui.confirm(..., { signal })` 在信号中止后结束等待；取消返回 false。Pi 并行批次先完成工具审批，再启动获准工具。因此停止时必须先发出 abort，再取消工具审批，避免解除最后一个审批等待时启动同批其他工具。扩展直接使用 fs 或 spawn 不经过这个管线。

**对应代码。** `src/host/pi/toolPermissions.ts` 在钩子中等待确认并传入 signal；`src/session/chatSession.ts` 暂存停止期间的工具审批，清队列、发 abort 后才发送取消；`tests/fixtures/permissionTools.ts` 演示嵌套调用。
