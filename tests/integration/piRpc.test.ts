// RPC 集成测试：用真实子进程验证分帧、请求匹配和异常退出。
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { PiRpc, type PiEvent } from "../../src/host/pi/piRpc";

const cli = resolve("tests/fixtures/fake-pi.cjs");

async function withRpc(
  run: (rpc: PiRpc, events: PiEvent[], closed: Promise<Error>) => Promise<void>,
) {
  const cwd = await mkdtemp(join(tmpdir(), "pi-rpc-"));
  const events: PiEvent[] = [];
  const closed = Promise.withResolvers<Error>();
  const rpc = new PiRpc(
    { nodePath: "node", args: [cli, "--mode", "rpc", "--no-session"], cwd, env: process.env },
    (event) => events.push(event),
    closed.resolve,
  );
  try {
    await run(rpc, events, closed.promise);
  } finally {
    rpc.dispose();
    await rpc.waitForExit();
    await rm(cwd, { recursive: true, force: true });
  }
}

test("RPC-01 按请求 ID 匹配乱序响应并正确解码分段 JSONL", async () => {
  await withRpc(async (rpc, events) => {
    const order: string[] = [];
    const earlier = rpc.request({ type: "get_messages" }).then(({ data }) => {
      order.push("messages");
      return data;
    });
    const later = rpc.request({ type: "get_last_assistant_text" }).then(({ data }) => {
      order.push("text");
      return data;
    });
    const [history, text] = await Promise.all([earlier, later]);
    expect(order).toEqual(["text", "messages"]);
    expect(history.messages).toEqual([]);
    expect(text.text).toBe("片段\u2028换行");
    expect(events.map((event) => event.type)).toEqual(["agent_start"]);
  });
});

test("RPC-02 子进程退出时拒绝等待中的请求并报告 stderr", async () => {
  await withRpc(async (rpc, _events, closed) => {
    const held = rpc.request({ type: "get_messages" });
    const exit = rpc.request({ type: "prompt", message: "exit" });
    await Promise.all([
      expect(held).rejects.toThrow("fixture exited"),
      expect(exit).rejects.toThrow("fixture exited"),
    ]);
    expect((await closed).message).toContain("（7）");
    await expect(rpc.request({ type: "get_state" })).rejects.toThrow("fixture exited");
  });
});
