// Pi 启动参数：为侧栏 RPC 和原生终端定位同一个随包 CLI。
import { accessSync, constants, readFileSync, statSync } from "node:fs";
import { delimiter, resolve } from "node:path";

/** 一次 Pi 启动所用的程序、参数、目录和环境。 */
export interface PiLaunch {
  nodePath: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
}

function resolveNode(env: NodeJS.ProcessEnv): string {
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

/** 为同一个工作区生成共享 Node、CLI 和环境的 RPC 与终端启动参数。 */
export function createPiLauncher(
  extensionPath: string,
  cwd: string,
): (mode: "rpc" | "tui") => PiLaunch {
  const env = { ...process.env };
  const nodePath = resolveNode(env);
  const cliPath = resolvePiCli(extensionPath);
  return (mode) => ({
    nodePath,
    args: mode === "rpc" ? [cliPath, "--mode", "rpc", "--no-session"] : [cliPath, "--no-session"],
    cwd,
    env: { ...env },
  });
}
