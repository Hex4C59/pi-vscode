// 入口：组装 Pi 会话、侧栏和打开命令。
import { existsSync } from "node:fs";
import * as vscode from "vscode";
import { PiChatView as PiChatViewProvider } from "./host/vscode/chatView";
import { createPiAgent } from "./host/pi/piAgent";
import { createPiLauncher } from "./host/pi/piLauncher";
import { createPiPlugins } from "./host/pi/piPlugins";
import { createPiSessionHistory } from "./host/pi/piSessionHistory";
import { openPiTerminal } from "./host/vscode/piTerminal";
import { ChatSession } from "./session/chatSession";
import type { ToolPermissionMode } from "./session/agentPort";
import type { SessionTarget } from "./session/sessionHistory";

export function activate(ctx: vscode.ExtensionContext) {
  const folder = vscode.workspace.workspaceFolders?.[0];
  const launch = folder && createPiLauncher(ctx.extensionUri.fsPath, folder.uri.fsPath);
  const key = folder ? `pi.session.${folder.uri.toString()}` : undefined;
  const permissionKey = key && `${key}.permissions`;
  const initialPermissionMode = permissionKey
    ? ctx.workspaceState.get<ToolPermissionMode>(permissionKey)
    : undefined;
  const initialTarget =
    (key ? ctx.workspaceState.get<SessionTarget>(key) : undefined) ??
    ({ kind: "continue" } as const);
  const session = new ChatSession({
    workspace: folder && { name: folder.name, path: folder.uri.fsPath },
    history: folder && createPiSessionHistory(folder.uri.fsPath),
    initialTarget,
    initialPermissionMode,
    openPort: launch && ((target, mode) => createPiAgent(launch("rpc", target, mode))),
    rememberPermissionMode: (mode) => {
      if (permissionKey)
        void ctx.workspaceState.update(permissionKey, mode).then(undefined, (error: unknown) => {
          void vscode.window.showErrorMessage(`无法保存 Pi 权限选择：${String(error)}`);
        });
    },
    remember: (target) => {
      if (key) void ctx.workspaceState.update(key, target);
    },
    fileExists: existsSync,
  });
  const plugins = createPiPlugins(ctx.extensionUri.fsPath, folder?.uri.fsPath);
  const provider = new PiChatViewProvider(ctx.extensionUri, folder, session, plugins, () => {
    if (!launch) return;
    const { nodePath, args, cwd, env } = launch("tui");
    openPiTerminal({ shellPath: nodePath, shellArgs: args, cwd, env }, ctx.subscriptions);
  });
  ctx.subscriptions.push(
    provider,
    vscode.window.registerWebviewViewProvider(PiChatViewProvider.viewType, provider),
    vscode.commands.registerCommand("pi.start", () =>
      vscode.commands.executeCommand("pi.chat.focus"),
    ),
  );
}
