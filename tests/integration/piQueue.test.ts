// Pi 队列端口测试：用假 Pi 验证插话、追加、清空队列与队列事件的映射。
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { createPiAgent } from "../../src/host/pi/piAgent";
import type { AgentEvent } from "../../src/session/agentPort";

const cli = resolve("tests/fixtures/fake-pi.cjs");

test("QUEUE-01 插话、追加与清空队列映射到 Pi 命令", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-queue-"));
  const launch = {
    nodePath: "node",
    args: [cli, "--mode", "rpc", "--continue"],
    cwd,
    env: process.env,
  };
  const events: AgentEvent[] = [];
  const connection = createPiAgent(launch).open((event) => events.push(event));
  try {
    await connection.getState();
    expect(await connection.submitPrompt("开始")).toBe("started");

    expect(await connection.steer("先看这里")).toBe("queued");
    expect(await connection.followUp("完成后再总结")).toBe("queued");
    expect(await connection.clearQueue()).toEqual({
      steering: ["先看这里"],
      followUp: ["完成后再总结"],
    });

    await connection.stop();
    expect(
      events.filter((event) => event.type === "queue_update").map((event) => event.queue),
    ).toEqual([
      { steering: ["先看这里"], followUp: [] },
      { steering: ["先看这里"], followUp: ["完成后再总结"] },
      { steering: [], followUp: [] },
    ]);
    expect(await readFile(join(cwd, "commands"), "utf8")).toBe(
      "get_state\nprompt\naccepted\nsteer\nfollow_up\nclear_queue\nabort\n",
    );
  } finally {
    await connection.dispose();
    await rm(cwd, { recursive: true, force: true });
  }
});
