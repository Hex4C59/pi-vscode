// 侧栏：把 Pi 会话接到 webview，给它提供 VS Code 的模型、命令选择和编辑器选区。
import * as path from "node:path";
import * as vscode from "vscode";
import type { AgentCommand } from "./session/agentPort";
import type { ChatSession, SessionUpdate } from "./session/chatSession";
import type { ChatStatus, HostToWebview, WebviewToHost } from "./protocol";

// 命令列表里只写来源，不把 Pi 的 scope 原词直接漏到界面上。
const commandScopeText: Record<AgentCommand["sourceInfo"]["scope"], string> = {
  user: "用户",
  project: "项目",
  temporary: "临时",
};

/** VS Code 隐藏侧栏时可以销毁页面，会话仍由扩展宿主保留。 */
export class PiChatViewProvider implements vscode.WebviewViewProvider, vscode.Disposable {
  static readonly viewType = "pi.chat";
  private readonly editorListener: vscode.Disposable;
  private editor = vscode.window.activeTextEditor;
  private view?: vscode.WebviewView;
  private unsubscribe?: () => void;

  constructor(
    private readonly extension: vscode.Uri,
    private readonly folder: vscode.WorkspaceFolder | undefined,
    private readonly session: ChatSession,
    private readonly openPiTerminal: () => void,
  ) {
    this.editorListener = vscode.window.onDidChangeActiveTextEditor((editor) => {
      if (editor) this.editor = editor;
    });
  }

  /** 页面就绪后再发快照，避免初次加载漏掉启动状态。 */
  resolveWebviewView(view: vscode.WebviewView) {
    this.view = view;
    const { webview } = view;
    const media = vscode.Uri.joinPath(this.extension, "media");
    const out = vscode.Uri.joinPath(this.extension, "out");
    webview.options = { enableScripts: true, localResourceRoots: [media, out] };

    const messages = webview.onDidReceiveMessage((message: WebviewToHost) => this.receive(message));
    this.unsubscribe?.();
    this.unsubscribe = this.session.subscribe((update) => this.post(update));
    view.onDidDispose(() => {
      messages.dispose();
      this.unsubscribe?.();
      this.unsubscribe = undefined;
      if (this.view === view) this.view = undefined;
    });
    const css = webview.asWebviewUri(vscode.Uri.joinPath(media, "chat.css"));
    const js = webview.asWebviewUri(vscode.Uri.joinPath(out, "chat.js"));
    webview.html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src ${webview.cspSource};">
  <link rel="stylesheet" href="${css}">
  <script defer src="${js}"></script>
  <title>Pi</title>
</head>
<body>
  <header class="toolbar">
    <button id="session" class="session" type="button" disabled title="选择会话">
      <span id="session-name">未连接</span>
      <span id="session-id" class="session-id"></span>
    </button>
    <button id="rename-session" class="quiet" type="button" disabled>改名</button>
    <span id="workspace" class="workspace"></span>
    <button id="new-session" class="quiet" type="button" disabled>＋ 新会话</button>
  </header>
  <main id="conversation" aria-label="会话记录">
    <div id="empty">
      <h1>用 Pi 处理工作区任务</h1>
      <p>可以让 Pi 读代码、修复问题或运行测试。</p>
    </div>
    <div id="entries"></div>
  </main>
  <section id="interaction" class="interaction" aria-label="Pi 请求" hidden>
    <strong id="dialog-title"></strong>
    <div id="dialog-fields"></div>
  </section>
  <section id="diagnostic" class="diagnostic" aria-label="启动失败" hidden>
    <strong id="diagnostic-kind" class="diagnostic-kind"></strong>
    <p id="diagnostic-methods" class="diagnostic-methods"></p>
    <pre id="diagnostic-stderr" class="diagnostic-stderr"></pre>
  </section>
  <form id="composer" class="composer">
    <div id="status" role="status">正在连接 Pi…</div>
    <textarea id="prompt" rows="3" aria-label="提问内容" placeholder="描述你的任务…"></textarea>
    <div class="actions">
      <button id="attach" class="quiet" type="button" title="将当前编辑器中的选区加入草稿">＋ 选区</button>
      <button id="command" class="quiet" type="button" title="选择 Pi 扩展命令并填入草稿" disabled>＋ 命令</button>
      <button id="model" class="quiet model" type="button" disabled>选择模型</button>
      <button id="connect" type="button" hidden>重连</button>
      <button id="open-terminal" class="quiet" type="button" hidden>在 Pi 终端中打开</button>
      <button id="stop" type="button" hidden>停止</button>
      <button id="send" type="submit" title="Enter 发送 · Shift+Enter 换行" disabled>发送</button>
    </div>
  </form>
</body>
</html>`;
  }

  /** 关闭窗口时清理编辑器监听和 Pi 会话。 */
  dispose() {
    this.editorListener.dispose();
    this.unsubscribe?.();
    this.session.dispose();
  }

  private receive(message: WebviewToHost) {
    switch (message.type) {
      case "ready":
        this.session.snapshot();
        void this.session.connect();
        break;
      case "connect":
        void this.session.connect();
        break;
      case "prompt":
        if (typeof message.text === "string") void this.session.submitPrompt(message.text);
        break;
      case "stop":
        void this.session.stop();
        break;
      case "new_session":
        void this.session.newSession();
        break;
      case "rename_session":
        void this.session.renameSession(async (current) => {
          const name = await vscode.window.showInputBox({
            prompt: "会话名称",
            value: current ?? "",
            validateInput: (value) => (value.trim() ? undefined : "名称不能为空"),
          });
          return name;
        });
        break;
      case "pick_session":
        void this.session.pickSession(async (sessions) => {
          if (!sessions.length) {
            void vscode.window.showInformationMessage("还没有可恢复的 Pi 会话。");
            return undefined;
          }
          const items = sessions.map((session) => ({
            label: session.name || session.firstMessage || "未命名会话",
            description: session.name ? session.firstMessage : undefined,
            detail: `${session.id} · ${new Date(session.modified).toLocaleString()}`,
            session,
          }));
          const item = await vscode.window.showQuickPick(items, {
            placeHolder: "选择 Pi 会话",
            matchOnDescription: true,
          });
          return item?.session;
        });
        break;
      case "pick_model":
        void this.session.pickModel(async (models) => {
          const items = models.map((model) => ({
            label: model.id,
            description: model.provider,
            model,
          }));
          const item = await vscode.window.showQuickPick(items, {
            placeHolder: "选择 Pi 的模型",
            matchOnDescription: true,
          });
          return item?.model;
        });
        break;
      case "pick_command":
        void this.session.pickCommand(async (commands) => {
          const items = commands.map((command) => ({
            label: command.name,
            description: command.description,
            detail: commandScopeText[command.sourceInfo.scope],
            command,
          }));
          const item = await vscode.window.showQuickPick(items, {
            placeHolder: "选择 Pi 的扩展命令",
            matchOnDescription: true,
          });
          return item?.command;
        });
        break;
      case "attach_selection":
        this.attachSelection();
        break;
      case "open_pi_terminal":
        void this.showTerminal();
        break;
      case "dialog":
        this.session.answerDialog(message.id, message.value);
        break;
    }
  }

  /** 先用失败的 RPC 进程交还工作目录，再打开原生 Pi 终端。 */
  private async showTerminal() {
    await this.session.waitForExit();
    this.openPiTerminal();
  }

  private attachSelection() {
    const editor = this.editor;
    if (
      !editor ||
      !this.folder ||
      editor.document.isClosed ||
      editor.selection.isEmpty ||
      vscode.workspace.getWorkspaceFolder(editor.document.uri)?.uri.toString() !==
        this.folder.uri.toString()
    ) {
      void vscode.window.showInformationMessage("请在 Pi 使用的工作区文件夹中选中一段代码。");
      return;
    }
    const selection = editor.document.getText(editor.selection);
    const file = path.relative(this.folder.uri.fsPath, editor.document.uri.fsPath);
    // 选区里也可能含有 Markdown 代码围栏，让外层围栏更长。
    const longestFence = (selection.match(/`+/g) ?? []).reduce(
      (length, run) => Math.max(length, run.length),
      2,
    );
    const fence = "`".repeat(longestFence + 1);
    const { start, end } = editor.selection;
    const lastLine = end.line > start.line && end.character === 0 ? end.line : end.line + 1;
    this.post({
      type: "draft",
      append: true,
      text: `${file}:${start.line + 1}-${lastLine}\n${fence}\n${selection}\n${fence}`,
    });
  }

  private post(update: SessionUpdate) {
    if (update.type === "snapshot" || update.type === "status") {
      // 启动诊断还在时才有可打开的原生 Pi，诊断清空按钮也跟着消失。
      const status: ChatStatus = {
        ...update.status,
        canOpenPiTerminal: update.status.startupDiagnostic !== undefined,
      };
      void this.view?.webview.postMessage({ ...update, status } satisfies HostToWebview);
      return;
    }
    void this.view?.webview.postMessage(update satisfies HostToWebview);
  }
}
