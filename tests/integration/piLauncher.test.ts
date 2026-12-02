// 集成测试：随包 CLI 从包清单定位，RPC 启动按会话目标生成参数。
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createLocalBashOperations } from "@earendil-works/pi-coding-agent";
import { join } from "node:path";
import { expect, test } from "vitest";
import { createPiLauncher } from "../../src/host/pi/piLauncher";
import type { SessionTarget } from "../../src/session/sessionHistory";

async function withLauncher(
  run: (launch: ReturnType<typeof createPiLauncher>, cli: string, root: string) => Promise<void>,
) {
  const root = await mkdtemp(join(tmpdir(), "pi-launch-"));
  const packageRoot = join(root, "node_modules", "@earendil-works", "pi-coding-agent");
  const cli = join(packageRoot, "dist", "bundle", "cli.js");
  await mkdir(join(packageRoot, "dist", "bundle"), { recursive: true });
  await writeFile(
    join(packageRoot, "package.json"),
    JSON.stringify({ name: "@earendil-works/pi-coding-agent", bin: { pi: "dist/bundle/cli.js" } }),
  );
  await writeFile(cli, "");
  try {
    await run(createPiLauncher(root, root), cli, root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("LAUNCH-01 RPC 默认接续最近会话，原生终端保持原启动参数", async () => {
  await withLauncher(async (launch, cli, root) => {
    expect(launch("rpc").args).toEqual([cli, "--mode", "rpc", "--continue"]);
    expect(launch("rpc").env.PI_VSCODE_SESSION_PREFLIGHT).toBe("1");
    expect(launch("tui").env.PI_VSCODE_SESSION_PREFLIGHT).toBeUndefined();
    expect(launch("rpc")).not.toHaveProperty("permissionMode");
    expect(launch("tui").args).toEqual([cli, "--no-session"]);
    expect(launch("rpc").cwd).toBe(root);
  });
});

test("LAUNCH-02 RPC 按文件、ID 和缺失文件生成会话目标", async () => {
  await withLauncher(async (launch, cli, root) => {
    const file = join(root, "session.jsonl");
    await writeFile(file, "");
    const targets: Array<[SessionTarget, string[]]> = [
      [{ kind: "continue" }, [cli, "--mode", "rpc", "--continue"]],
      [{ kind: "file", path: file }, [cli, "--mode", "rpc", "--session", file]],
      [{ kind: "file", path: join(root, "missing.jsonl") }, [cli, "--mode", "rpc", "--continue"]],
      [
        { kind: "id", id: "session-empty" },
        [cli, "--mode", "rpc", "--session-id", "session-empty"],
      ],
    ];
    for (const [target, args] of targets) {
      expect(launch("rpc", target).args).toEqual(args);
      expect(launch("rpc", target).args).not.toContain("--no-session");
    }
  });
});

test("LAUNCH-03 工作区 Bash 在管道末端成功时仍返回前段退出码", async () => {
  await withLauncher(async (launch, _, root) => {
    const { cwd, env } = launch("rpc");
    await writeFile(join(root, "workspace-marker"), "ok");
    const result = await createLocalBashOperations().exec(
      "test -f workspace-marker || exit 99; (exit 23) 2>&1 | tail -5",
      cwd,
      { env, onData: () => {} },
    );
    expect(result.exitCode).toBe(23);
  });
});
