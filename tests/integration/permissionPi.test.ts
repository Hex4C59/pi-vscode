// 真实 Pi 权限接续测试：覆盖空会话设置与落盘后的会话恢复。
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { createPiAgent } from "../../src/host/pi/piAgent";
import { createPiLauncher } from "../../src/host/pi/piLauncher";
import { ChatSession } from "../../src/session/chatSession";
import { startFakeModel } from "../fixtures/fake-model-server";

async function withSession(run: (session: ChatSession) => Promise<void>) {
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
    openPort: (target, mode) => {
      const launch = launcher("rpc", target, mode);
      return createPiAgent({ ...launch, env: { ...launch.env, PI_CODING_AGENT_DIR: agentDir } });
    },
    remember: () => {},
    fileExists: existsSync,
  });
  try {
    await session.connect();
    expect(session.getSnapshot().status.phase).toBe("idle");
    await run(session);
  } finally {
    session.dispose();
    await session.waitForExit();
    await model.close();
    await rm(root, { recursive: true, force: true });
  }
}

test("PERMISSION-07 空会话切换权限保留模型与推理档位", async () => {
  await withSession(async (session) => {
    const id = session.getSnapshot().status.session?.id;
    await session.setModel({ provider: "fixture", id: "reasoning" });
    await session.setThinkingLevel("high");
    await session.setPermissionMode("read_only");
    expect(session.getSnapshot().status).toMatchObject({
      phase: "idle",
      session: { id },
      model: { provider: "fixture", id: "reasoning" },
      thinkingLevel: "high",
      permissions: { selected: "read_only", applied: "read_only" },
    });
  });
}, 30000);

test("NEW-EMPTY-03 使用空会话和独立新建都通过 Pi 确认的工具权限", async () => {
  await withSession(async (session) => {
    await session.setPermissionMode("read_only");
    const before = session.getSnapshot().status;
    await session.newSession(true);
    expect(session.getSnapshot().status).toMatchObject({
      session: before.session,
      permissions: before.permissions,
      model: before.model,
    });
    await session.newSession();
    const after = session.getSnapshot().status;
    expect(after.session?.id).not.toBe(before.session?.id);
    expect(after).toMatchObject({
      phase: "idle",
      permissions: { selected: "read_only", applied: "read_only" },
    });
  });
}, 30000);

test("PERMISSION-08 会话落盘后切换权限仍保留历史和身份", async () => {
  await withSession(async (session) => {
    const id = session.getSnapshot().status.session?.id;
    await session.setPermissionMode("read_only");
    await session.submitPrompt("E2E 权限 read");
    await expect.poll(() => session.getSnapshot().status.phase).toBe("idle");
    await session.setPermissionMode("auto");
    expect(session.getSnapshot().status).toMatchObject({
      phase: "idle",
      session: { id },
      permissions: { selected: "auto", applied: "auto" },
    });
    expect(session.getSnapshot().entries).toContainEqual(
      expect.objectContaining({ kind: "user", text: "E2E 权限 read" }),
    );
  });
}, 30000);
