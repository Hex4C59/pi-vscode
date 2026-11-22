// 入口：把 Pi 聊天面板和打开命令注册到 VS Code。
import * as vscode from "vscode";
import { PiChatViewProvider } from "./chatView";
import { createPiAgent } from "./host/pi/piAgent";
import { createPiLauncher } from "./host/pi/piLauncher";
import { openPiTerminal } from "./host/vscode/piTerminal";

export function activate(ctx: vscode.ExtensionContext) {
  const folder = vscode.workspace.workspaceFolders?.[0];
  const launch = folder && createPiLauncher(ctx.extensionUri.fsPath, folder.uri.fsPath);
  const provider = new PiChatViewProvider(
    ctx.extensionUri,
    folder,
    launch && createPiAgent(launch("rpc")),
    () => {
      if (!launch) return;
      const { nodePath, args, cwd, env } = launch("tui");
      openPiTerminal({ shellPath: nodePath, shellArgs: args, cwd, env }, ctx.subscriptions);
    },
  );
  ctx.subscriptions.push(
    provider,
    vscode.window.registerWebviewViewProvider(PiChatViewProvider.viewType, provider),
    vscode.commands.registerCommand("pi.start", () =>
      vscode.commands.executeCommand("pi.chat.focus"),
    ),
  );
}
