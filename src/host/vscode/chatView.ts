// 侧栏视图：注册 Webview，把每个页面绑定接到宿主，并在释放时清理。
import * as vscode from "vscode";
import type { HostToWebview, WebviewToHost } from "../../contracts/sidebar";
import type { PiPlugins } from "../pi/piPlugins";
import type { ChatSession } from "../../session/chatSession";
import { createAttachments } from "./attachments";
import { createChangePreview } from "./changePreview";
import { createChatHost } from "./chatBridge";
import { chatHtml } from "./chatHtml";
import { pickDiagnostic } from "./diagnostics";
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
    folder: vscode.WorkspaceFolder | undefined,
    private readonly session: ChatSession,
    plugins: PiPlugins,
    private readonly openPiTerminal: () => void,
  ) {
    this.editorListener = vscode.window.onDidChangeActiveTextEditor((editor) => {
      if (editor) this.editor = editor;
    });
    this.changePreview = createChangePreview((id) => session.getWritePreview(id));
    const attachments =
      folder &&
      createAttachments({
        root: folder.uri.fsPath,
        findFiles: (signal) => findWorkspaceFiles(folder, signal),
        owns: (path) =>
          vscode.workspace.getWorkspaceFolder(vscode.Uri.file(path))?.uri.toString() ===
          folder.uri.toString(),
      });
    this.host = createChatHost({
      session,
      plugins,
      attachments,
      pickImage: async () => {
        const selected = await vscode.window.showOpenDialog({
          title: "选择图片附件",
          openLabel: "添加图片",
          defaultUri: folder?.uri,
          canSelectFiles: true,
          canSelectFolders: false,
          canSelectMany: false,
          filters: { 图片: ["png", "jpg", "jpeg"] },
        });
        const image = selected?.[0];
        if (!image) return;
        if (image.scheme !== "file") throw new Error("请选择本地图片。");
        return image.fsPath;
      },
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
      pickDiagnostic: async () => {
        const group = vscode.window.tabGroups.activeTabGroup;
        const editor = vscode.window.activeTextEditor ?? this.editor;
        if (
          !editor ||
          editor.document.isClosed ||
          editor.viewColumn !== group.viewColumn ||
          !vscode.window.visibleTextEditors.includes(editor)
        )
          throw new Error("请先打开一个活动文件。");
        const { document } = editor;
        if (!vscode.window.activeTextEditor) {
          const tab = group.activeTab?.input;
          if (
            !(tab instanceof vscode.TabInputText) ||
            tab.uri.toString() !== document.uri.toString()
          )
            throw new Error("请先打开一个活动文件。");
        }
        if (!attachments || document.uri.scheme !== "file")
          throw new Error("请在 Pi 使用的工作区文件夹中选择诊断。");
        const line = editor.selection.active.line;
        const version = document.version;
        await attachments.diagnosticPath(document.uri.fsPath);
        if (document.isClosed || document.version !== version)
          throw new Error("文件已经变化，请重新选择诊断。");
        return pickDiagnostic(
          {
            file: document.uri.fsPath,
            line,
            get version() {
              return document.isClosed ? -1 : document.version;
            },
            readLines: (first, last) =>
              document.getText(
                new vscode.Range(
                  document.lineAt(first).range.start,
                  document.lineAt(last).range.end,
                ),
              ),
          },
          vscode.languages.getDiagnostics(document.uri),
          (choices) =>
            vscode.window.showQuickPick(choices, {
              placeHolder: "选择要添加的诊断",
              matchOnDetail: true,
            }),
        );
      },
      readSelection: () => readSelection(this.editor),
      openFile: async ({ file, line }) => {
        const position = line && line > 0 ? new vscode.Position(line - 1, 0) : undefined;
        await vscode.commands.executeCommand("vscode.open", vscode.Uri.file(file), {
          ...(position ? { selection: new vscode.Range(position, position) } : {}),
        });
      },
      openSelection: async ({ file, start, end }) => {
        const document = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
        const range = new vscode.Range(start.line, start.character, end.line, end.character);
        await vscode.window.showTextDocument(document, {
          selection: document.validateRange(range),
        });
      },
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
}
