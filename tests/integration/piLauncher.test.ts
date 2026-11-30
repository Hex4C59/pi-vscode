// 集成测试：随包 CLI 从包清单定位，RPC 启动按会话目标生成参数。
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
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
    expect(launch("rpc").args).toEqual([
      cli,
      "--mode",
      "rpc",
      "--continue",
      "--extension",
      join(root, "out", "toolPermissions.js"),
    ]);
    expect(launch("rpc").env.PI_VSCODE_SESSION_PREFLIGHT).toBe("1");
    expect(launch("tui").env.PI_VSCODE_SESSION_PREFLIGHT).toBeUndefined();
    expect(launch("rpc")).toHaveProperty("permissionMode", "confirm");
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
      expect(launch("rpc", target).args).toEqual([
        ...args,
        "--extension",
        join(root, "out", "toolPermissions.js"),
      ]);
      expect(launch("rpc", target).args).not.toContain("--no-session");
    }
  });
});

test("LAUNCH-03 权限模式传给子进程，不修改宿主环境", async () => {
  await withLauncher(async (launch) => {
    const before = process.env.PI_VSCODE_PERMISSION_MODE;
    const configured = launch as unknown as (
      mode: "rpc",
      target: SessionTarget,
      permission: string,
    ) => ReturnType<typeof launch> & { permissionMode: string };
    for (const mode of ["read_only", "confirm", "auto"]) {
      const result = configured("rpc", { kind: "id", id: "empty-session" }, mode);
      expect(result.permissionMode).toBe(mode);
      expect(result.env.PI_VSCODE_PERMISSION_MODE).toBe(mode);
      expect(result.args).toContain("empty-session");
    }
    expect(process.env.PI_VSCODE_PERMISSION_MODE).toBe(before);
  });
});
