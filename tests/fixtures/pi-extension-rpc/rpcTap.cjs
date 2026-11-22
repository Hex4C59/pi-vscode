// RPC 管道转发：启动随包 Pi，透传三个流，并记录送进 Pi 的界面应答帧。
const { spawn } = require("node:child_process");
const { appendFileSync } = require("node:fs");

// 用法：node rpcTap.cjs <cli.js> [Pi 参数...]。记录路径由 PI_E2E_RPC_TAP 指定。
const [cli, ...args] = process.argv.slice(2);
if (!cli) throw new Error("用法：node rpcTap.cjs <cli.js> [Pi 参数...]");
const recordPath = process.env.PI_E2E_RPC_TAP;

function record(entry) {
  if (!recordPath) return;
  appendFileSync(recordPath, `${JSON.stringify(entry)}\n`);
}

const child = spawn(process.execPath, [cli, ...args], {
  cwd: process.cwd(),
  env: process.env,
  stdio: ["pipe", "pipe", "pipe"],
  windowsHide: true,
});

// 记下 Pi 自己的 PID，测试才能核对终端启动时旧进程已退出。
record({ type: "spawn", pid: child.pid });

// stdin 必须原样转发，所以边转发边按 LF 复制一份用于解析记录。
let pending = "";
process.stdin.on("data", (chunk) => {
  child.stdin.write(chunk);
  pending += chunk.toString("utf8");
  let newline;
  while ((newline = pending.indexOf("\n")) !== -1) {
    const raw = pending.slice(0, newline);
    pending = pending.slice(newline + 1);
    let frame;
    try {
      frame = JSON.parse(raw);
    } catch {
      continue;
    }
    if (frame.type === "extension_ui_response") {
      record({ type: "extension_ui_response", id: frame.id, raw });
    }
  }
});
process.stdin.on("end", () => child.stdin.end());
// Pi 先退出时 stdin 还会继续收到写入，不吞掉会抛未处理的 EPIPE。
child.stdin.on("error", () => undefined);

child.stdout.pipe(process.stdout);
child.stderr.pipe(process.stderr);

child.once("close", (code, signal) => {
  record({ type: "exit", code, signal });
  // 关掉 stdout 让上层按 close 收尾，退出码沿用 Pi 的。
  process.stdout.end(() => process.exit(code ?? (signal ? 1 : 0)));
});
