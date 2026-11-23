// 集成测试：随包 CLI 从包清单定位，不写死包内目录。
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { createPiLauncher } from "../../src/host/pi/piLauncher";

test("LAUNCH-01 按包清单的 bin.pi 生成 RPC 与终端启动参数", async () => {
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
    const launch = createPiLauncher(root, root);
    expect(launch("rpc").args).toEqual([cli, "--mode", "rpc", "--no-session"]);
    expect(launch("tui").args).toEqual([cli, "--no-session"]);
    expect(launch("rpc").cwd).toBe(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
