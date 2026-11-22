// Pi 终端：在 VS Code 的集成终端中启动 Pi。
import { type ExtensionContext, window } from "vscode";

type PiTerminalOptions = {
  shellPath: string;
  shellArgs: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
};

/** 打开原生 Pi 终端，并随扩展窗口一起释放。 */
export function openPiTerminal(
  { shellPath, shellArgs, cwd, env }: PiTerminalOptions,
  subscriptions: ExtensionContext["subscriptions"],
) {
  const terminal = window.createTerminal({
    name: "Pi",
    shellPath,
    shellArgs,
    cwd,
    env,
    // 重开窗口时应由当前会话决定是否再启动 Pi。
    isTransient: true,
  });
  subscriptions.push(terminal);
  terminal.show();
}
