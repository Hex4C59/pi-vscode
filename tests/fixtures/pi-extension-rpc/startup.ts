// 在真实 Pi 启动时显示确认提示，并记录 RPC 与原生终端的启动信息。
import { appendFile, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export const startupRecordEnv = "PI_E2E_STARTUP_RECORD";
export const startupKeepAliveEnv = "PI_E2E_STARTUP_KEEP_ALIVE";
// stderr 故意带尖括号，用来验证侧栏把诊断当纯文本渲染而不是 Markdown。
export const startupRpcStderr = "AC-03 rpc 正在等待启动确认 <startup>";
export const startupPromptTitle = "AC-03 启动确认";
export const startupPromptMessage = "请确认后继续 Pi 启动";
export const startupCommand = "fixture-startup-ready";
export const startupCommandResult = "AC-03 启动命令已完成";

export type StartupRecord = {
  mode: "rpc" | "tui";
  pid: number;
  nodePath: string;
  cliPath: string;
  cwd: string;
  rpcPid?: number | null;
  rpcExited?: boolean | null;
};

async function previousRpcPid(recordPath: string) {
  const log = await readFile(recordPath, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return "";
    throw error;
  });
  return log
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as StartupRecord)
    .findLast(({ mode }) => mode === "rpc")?.pid;
}

function processExited(pid: number) {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ESRCH") return true;
    throw error;
  }
}

/** 加载启动确认和答复后可执行的测试命令。 */
export default function startup(pi: ExtensionAPI) {
  pi.on("session_start", async (event, ctx) => {
    if (event.reason !== "startup" || (ctx.mode !== "rpc" && ctx.mode !== "tui")) return;
    const recordPath = process.env[startupRecordEnv];
    if (!recordPath) throw new Error(`请设置 ${startupRecordEnv}`);

    const record: StartupRecord = {
      mode: ctx.mode,
      pid: process.pid,
      nodePath: process.execPath,
      cliPath: resolve(process.argv[1]),
      cwd: process.cwd(),
    };
    if (ctx.mode === "tui") {
      const rpcPid = await previousRpcPid(recordPath);
      record.rpcPid = rpcPid ?? null;
      record.rpcExited = rpcPid === undefined ? null : processExited(rpcPid);
    }
    await appendFile(recordPath, `${JSON.stringify(record)}\n`);
    process.stderr.write(
      `${ctx.mode === "rpc" ? startupRpcStderr : "AC-03 tui 正在等待启动确认"}\n`,
    );

    // Pi 1.5.2 在 session_start 返回后才读取 RPC stdin。
    // 保活时才能等到握手超时，无活跃句柄时 Pi 发出确认请求后会自行退出。
    const keepAlive =
      ctx.mode === "rpc" && process.env[startupKeepAliveEnv] !== "0"
        ? setInterval(() => undefined, 1_000)
        : undefined;
    try {
      await ctx.ui.confirm(startupPromptTitle, startupPromptMessage);
    } finally {
      clearInterval(keepAlive);
    }
  });

  pi.registerCommand(startupCommand, {
    description: "显示启动测试的预设结果",
    handler: async (_args, ctx) => {
      ctx.ui.notify(startupCommandResult, "info");
    },
  });
}
