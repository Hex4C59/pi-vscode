// Pi 设置端口测试：用假 Pi 验证档位查询、设置和确认值的映射。
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { createPiAgent } from "../../src/host/pi/piAgent";

const cli = resolve("tests/fixtures/fake-pi.cjs");

test("T010 Pi 端口映射档位查询、设置和确认值", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-settings-"));
  const launch = {
    nodePath: "node",
    args: [cli, "--mode", "rpc", "--continue"],
    cwd,
    env: process.env,
  };
  const connection = createPiAgent(launch).open(() => {});
  try {
    const initial = await connection.getState();
    expect(initial).toMatchObject({
      model: { provider: "test", id: "local" },
      supportsImages: false,
      thinkingLevel: "off",
    });
    expect(await connection.listThinkingLevels()).toEqual(["off"]);

    expect(await connection.setModel({ provider: "test", id: "thinking" })).toEqual({
      provider: "test",
      id: "thinking",
    });
    expect(await connection.listThinkingLevels()).toEqual([
      "off",
      "minimal",
      "low",
      "medium",
      "high",
    ]);

    await connection.setThinkingLevel("low");
    // 设置回执不带确认值，Pi 的实际值从 get_state 读取。
    expect(await connection.getState()).toMatchObject({
      thinkingLevel: "low",
      supportsImages: true,
    });
    expect(await readFile(join(cwd, "commands"), "utf8")).toBe(
      "get_state\nget_available_thinking_levels\nset_model\nget_available_thinking_levels\nset_thinking_level\nget_state\n",
    );
  } finally {
    connection.dispose();
    await connection.dispose();
    await rm(cwd, { recursive: true, force: true });
  }
});
