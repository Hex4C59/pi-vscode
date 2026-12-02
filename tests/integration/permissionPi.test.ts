// 真实 Pi 权限接续测试：覆盖空会话设置与落盘后的会话恢复。
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { createPiAgent } from "../../src/host/pi/piAgent";
import { createPiLauncher } from "../../src/host/pi/piLauncher";
import { ChatSession } from "../../src/session/chatSession";
import { startFakeModel } from "../fixtures/fake-model-server";

async function withSession(run: (session: ChatSession, agentDir: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "pi-permission-resume-"));
  const cwd = join(root, "workspace");
  const agentDir = join(root, "agent");
  const model = await startFakeModel();
  await mkdir(cwd);
  await mkdir(agentDir);
  await writeFile(join(cwd, "fixture.txt"), "hello from workspace\n");
  await writeFile(
    join(agentDir, "settings.json"),
    JSON.stringify({ defaultProvider: "fixture", defaultModel: "plain" }),
  );
  await writeFile(
    join(agentDir, "models.json"),
    JSON.stringify({
      providers: {
        fixture: {
          baseUrl: model.url,
          api: "openai-completions",
          apiKey: "test",
          models: [
            { id: "plain", reasoning: false },
            { id: "reasoning", reasoning: true },
          ],
        },
      },
    }),
  );
  const launcher = createPiLauncher(process.cwd(), cwd);
  const session = new ChatSession({
    workspace: { name: "fixture", path: cwd },
    initialTarget: { kind: "continue" },
    openPort: (target) => {
      const launch = launcher("rpc", target);
      return createPiAgent({ ...launch, env: { ...launch.env, PI_CODING_AGENT_DIR: agentDir } });
    },
    remember: () => {},
    fileExists: existsSync,
  });
  try {
    await session.connect();
    expect(session.getSnapshot().status.phase).toBe("idle");
    await run(session, agentDir);
  } finally {
    session.dispose();
    await session.waitForExit();
    await model.close();
    await rm(root, { recursive: true, force: true });
  }
}

test("PERMISSION-07 加载、选择、取消和卸载真实 Pi 命令", async () => {
  await withSession(async (session, agentDir) => {
    const start = session.getSnapshot();
    expect(start.status.hasPermissionsCommand).toBeFalsy();
    const dir = join(agentDir, "extensions");
    const plugin = join(dir, "permissions.ts");
    await mkdir(dir, { recursive: true });
    await copyFile("tests/fixtures/permissionsCommand.ts", plugin);
    expect(await session.applyPlugins()).toContain("permissions");
    const status = () => session.getSnapshot().status;
    expect(status().hasPermissionsCommand).toBe(true);
    for (const answer of [null, "review-next"]) {
      const pending = session.openPermissions();
      await expect.poll(() => status().dialog?.method).toBe("select");
      const dialog = status().dialog!;
      expect(dialog).toMatchObject({
        presentation: "permissions",
        options: ["ask", "review-next"],
      });
      session.answerDialog(dialog.id, answer);
      await pending;
      expect(status().pluginDisplay?.statuses).toContainEqual({
        key: "permissions",
        text: "Permissions: " + (answer ?? "ask"),
      });
      expect(status().session?.id).toBe(start.status.session?.id);
      expect(session.getSnapshot().entries).toEqual(start.entries);
    }
    await rm(plugin);
    await session.applyPlugins();
    expect(status().hasPermissionsCommand).toBe(false);
    expect(status().pluginDisplay?.statuses ?? []).toEqual([]);
  });
}, 30000);
