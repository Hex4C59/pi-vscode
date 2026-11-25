// 侧栏视图：注册 Webview，把每个页面绑定接到宿主，并在释放时清理。
import * as vscode from "vscode";
import type { HostToWebview, WebviewToHost } from "../../contracts/sidebar";
import type { ChatSession } from "../../session/chatSession";
import { createFileReferences } from "./attachments";
import { createChangePreview } from "./changePreview";
import { createChatHost } from "./chatBridge";
import { chatHtml } from "./chatHtml";
import { readSelection } from "./selection";

async function findWorkspaceFiles(folder: vscode.WorkspaceFolder, signal: AbortSignal) {
  const cancellation = new vscode.CancellationTokenSource();
  const cancel = () => cancellation.cancel();
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const pattern = new vscode.RelativePattern(folder, "**/*");
    const files = await vscode.workspace.findFiles(
      pattern,
      undefined,
      undefined,
      cancellation.token,
    );
    return files.map((file) => file.fsPath);
  } finally {
    signal.removeEventListener("abort", cancel);
    cancellation.dispose();
  }
}

/** VS Code 隐藏侧栏时可以销毁页面，会话仍由扩展宿主保留。 */
export class PiChatView implements vscode.WebviewViewProvider, vscode.Disposable {
  static readonly viewType = "pi.chat";
  private readonly editorListener: vscode.Disposable;
  private readonly changePreview: ReturnType<typeof createChangePreview>;
  private editor = vscode.window.activeTextEditor;
  private host: ReturnType<typeof createChatHost>;
  private binding?: ReturnType<ReturnType<typeof createChatHost>["bind"]>;

  constructor(
    private readonly extension: vscode.Uri,
    private readonly folder: vscode.WorkspaceFolder | undefined,
    private readonly session: ChatSession,
    private readonly openPiTerminal: () => void,
  ) {
    this.editorListener = vscode.window.onDidChangeActiveTextEditor((editor) => {
      if (editor) this.editor = editor;
    });
    this.changePreview = createChangePreview((id) => session.getWritePreview(id));
    this.host = createChatHost({
      session,
      attachments:
        folder &&
        createFileReferences({
          root: folder.uri.fsPath,
          findFiles: (signal) => findWorkspaceFiles(folder, signal),
          owns: (path) =>
            vscode.workspace.getWorkspaceFolder(vscode.Uri.file(path))?.uri.toString() ===
            folder.uri.toString(),
        }),
      showInputBox: async (options) =>
        vscode.window.showInputBox({
          ...options,
          // 空白名称直接拦在输入框里，不写 Pi。
          validateInput: (value) => (value.trim() ? undefined : "名称不能为空"),
        }),
      showQuickPick: async (items, options) =>
        (await vscode.window.showQuickPick(items as unknown as vscode.QuickPickItem[], options)) as
          Record<string, unknown> | undefined,
      showInformationMessage: (message) => void vscode.window.showInformationMessage(message),
      attachSelection: () => this.attachSelection(),
      openPiTerminal,
      openWritePreview: this.changePreview.open,
    });
  }

  /** 页面就绪后由宿主发快照；每次加载建立独立绑定。 */
  resolveWebviewView(view: vscode.WebviewView) {
    const { webview } = view;
    const media = vscode.Uri.joinPath(this.extension, "media");
    const out = vscode.Uri.joinPath(this.extension, "out");
    webview.options = { enableScripts: true, localResourceRoots: [media, out] };
    // asWebviewUri 要具体文件，传目录会得到一个指向目录的地址。
    webview.html = chatHtml(
      webview,
      vscode.Uri.joinPath(media, "chat.css"),
      vscode.Uri.joinPath(out, "chat.js"),
    );

    this.binding?.dispose();
    const binding = this.host.bind((message: HostToWebview) => void webview.postMessage(message));
    this.binding = binding;
    const messages = webview.onDidReceiveMessage((message: WebviewToHost) =>
      binding.receive(message),
    );
    view.onDidDispose(() => {
      messages.dispose();
      binding.dispose();
      if (this.binding === binding) this.binding = undefined;
    });
  }

  /** 关闭窗口时清理编辑器监听和 Pi 会话。 */
  dispose() {
    this.editorListener.dispose();
    this.changePreview.dispose();
    this.binding?.dispose();
    this.session.dispose();
  }

  private attachSelection() {
    const text = readSelection(this.editor, this.folder, (editor) =>
      vscode.workspace.getWorkspaceFolder(editor.document.uri),
    );
    if (!text) {
      void vscode.window.showInformationMessage("请在 Pi 使用的工作区文件夹中选中一段代码。");
    }
    return text;
  }
}
