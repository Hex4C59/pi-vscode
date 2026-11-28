// Pi 权限适配测试：就绪必须匹配模式，工具审批内容必须能关联真实调用。
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { createPiAgent } from "../../src/host/pi/piAgent";
import type { AgentEvent } from "../../src/session/agentPort";

async function withPermissionPi(
  status: string,
  run: (
    connection: ReturnType<ReturnType<typeof createPiAgent>["open"]>,
    events: AgentEvent[],
    cwd: string,
  ) => Promise<void>,
) {
  const cwd = await mkdtemp(join(tmpdir(), "pi-permissions-"));
  const events: AgentEvent[] = [];
  const launch = {
    nodePath: process.execPath,
    args: [resolve("tests/fixtures/fake-permissions.cjs")],
    cwd,
    env: { ...process.env, PI_TEST_PERMISSION_STATUS: status },
    permissionMode: "confirm" as const,
  };
  const connection = createPiAgent(launch).open((event) => events.push(event));
  try {
    await run(connection, events, cwd);
  } finally {
    await connection.dispose();
    await rm(cwd, { recursive: true, force: true });
  }
}

test("PERMISSION-04 受管 Pi 只有在权限模式匹配后才连接", async () => {
  for (const status of ["missing", "read_only", "invalid"]) {
    await withPermissionPi(status, async (connection) => {
      await expect(connection.getState()).rejects.toThrow("权限");
    });
  }
  await withPermissionPi("confirm", async (connection) => {
    expect(await connection.getState()).toMatchObject({ permissionMode: "confirm" });
  });
});

test("PERMISSION-05 工具确认映射调用身份，无法展示时立即取消", async () => {
  await withPermissionPi("confirm", async (connection, events, cwd) => {
    await connection.getState();
    await connection.submitPrompt("valid");
    expect(events).toContainEqual({
      type: "extension_ui_request",
      request: {
        id: "approval",
        method: "tool_approval",
        approval: { callId: "call", tool: "bash", input: '{"command":"pwd"}' },
      },
    });
    await connection.submitPrompt("malformed");
    await expect
      .poll(async () => JSON.parse((await readFile(join(cwd, "answers.jsonl"), "utf8")).trim()))
      .toEqual({ type: "extension_ui_response", id: "approval", cancelled: true });
  });
});
