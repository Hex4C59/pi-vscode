// Pi 启动参数：为侧栏 RPC 和原生终端定位同一个随包 CLI。
import { accessSync, constants, existsSync, readFileSync, statSync } from "node:fs";
import { delimiter, resolve } from "node:path";
import type { SessionTarget } from "../../session/sessionHistory";
import type { ToolPermissionMode } from "../../session/agentPort";

/** 一次 Pi 启动所用的程序、参数、目录和环境。 */
export interface PiLaunch {
  nodePath: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  permissionMode?: ToolPermissionMode;
}

/** 从宿主 PATH 解析真正的 Node.js，避免把 Electron 当成 worker 运行时。 */
export function resolveNode(env: NodeJS.ProcessEnv): string {
  const windows = process.platform === "win32";
  const pathKey = windows
    ? (Object.keys(env).find((key) => key.toUpperCase() === "PATH") ?? "PATH")
    : "PATH";
  const executable = windows ? "node.exe" : "node";
  for (const directory of (env[pathKey] ?? "").split(delimiter)) {
    if (!directory) continue;
    const candidate = resolve(
      windows ? directory.replace(/^"(.*)"$/, "$1") : directory,
      executable,
    );
    try {
      if (!statSync(candidate, { throwIfNoEntry: false })?.isFile()) continue;
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (code !== "ENOENT" && code !== "ENOTDIR" && code !== "EACCES" && code !== "EPERM")
        throw error;
    }
  }
  throw new Error("在宿主 PATH 中找不到可执行的 Node.js。");
}

/** 从安装目录的包清单取 `bin.pi`，包内目录调整时不用改这里。 */
export function resolvePiCli(extensionPath: string): string {
  const packageRoot = resolve(extensionPath, "node_modules", "@earendil-works", "pi-coding-agent");
  const manifest = JSON.parse(readFileSync(resolve(packageRoot, "package.json"), "utf8")) as {
    bin?: { pi?: string };
  };
  if (!manifest.bin?.pi) throw new Error("随包 Pi 的 package.json 没有声明 bin.pi。");
  return resolve(packageRoot, manifest.bin.pi);
}

/** RPC 可按会话目标恢复，原生终端继续沿用原来的临时会话参数。 */
export interface PiLauncher {
  (mode: "rpc", target?: SessionTarget, permissionMode?: ToolPermissionMode): PiLaunch;
  (mode: "tui"): PiLaunch;
}

/** 把恢复目标换成 Pi 的会话启动参数。 */
function sessionArgs(target: SessionTarget | undefined): string[] {
  if (target?.kind === "file")
    return existsSync(target.path) ? ["--session", target.path] : ["--continue"];
  if (target?.kind === "id") return ["--session-id", target.id];
  return ["--continue"];
}

/** 为同一个工作区生成共享 Node、CLI 和环境的 RPC 与终端启动参数。 */
export function createPiLauncher(extensionPath: string, cwd: string): PiLauncher {
  const env = { ...process.env };
  delete env.PI_VSCODE_SESSION_PREFLIGHT;
  const nodePath = resolveNode(env);
  const cliPath = resolvePiCli(extensionPath);
  const toolPermissions = resolve(extensionPath, "out", "toolPermissions.js");
  return (
    mode: "rpc" | "tui",
    target?: SessionTarget,
    permissionMode: ToolPermissionMode = "confirm",
  ) => ({
    nodePath,
    args:
      mode === "rpc"
        ? [cliPath, "--mode", "rpc", ...sessionArgs(target), "--extension", toolPermissions]
        : [cliPath, "--no-session"],
    cwd,
    env:
      mode === "rpc"
        ? { ...env, PI_VSCODE_PERMISSION_MODE: permissionMode, PI_VSCODE_SESSION_PREFLIGHT: "1" }
        : { ...env },
    ...(mode === "rpc" ? { permissionMode } : {}),
  });
}
