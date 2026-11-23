// 会话集成测试：从公开方法验证侧栏状态和停止时序。
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test, vi } from "vitest";
import { AgentClient } from "../../src/agentClient";
import { createPiAgent } from "../../src/host/pi/piAgent";
import type { HostToWebview } from "../../src/protocol";

vi.mock("node:child_process", { spy: true });

const cli = resolve("tests/fixtures/fake-pi.cjs");

/** 用受控的假 Pi 组装启动参数，cwd 由用例指定。 */
const launch = (cwd: string) => ({
  nodePath: "node",
  args: [cli, "--mode", "rpc", "--no-session"],
  cwd,
  env: process.env,
});

async function withAgent(
  run: (agent: AgentClient, cwd: string, messages: HostToWebview[]) => Promise<void>,
) {
  const cwd = await mkdtemp(join(tmpdir(), "pi-session-"));
  const messages: HostToWebview[] = [];
  const agent = new AgentClient(createPiAgent(launch(cwd)), "fixture", (message) =>
    messages.push(structuredClone(message)),
  );
  try {
    await agent.start();
    await run(agent, cwd, messages);
  } finally {
    // 释放测试子进程正在等待的文件信号，让它可以正常退出。
    await Promise.all([writeFile(join(cwd, "accept"), ""), writeFile(join(cwd, "settle"), "")]);
    agent.dispose();
    await agent.waitForExit();
    await rm(cwd, { recursive: true, force: true });
  }
}

const phase = (messages: HostToWebview[]) =>
  messages.findLast((message) => message.type === "status")?.status.phase;

test("SESSION-01 直到 agent_settled 才可再发送，重开能恢复两条记录", async () => {
  await withAgent(async (agent, cwd, messages) => {
    await agent.prompt("settle");
    await expect
      .poll(() =>
        messages.some(
          (message) =>
            message.type === "entry" &&
            message.entry.kind === "assistant" &&
            message.entry.text === "片段",
        ),
      )
      .toBe(true);
    await agent.prompt("不能提前发送");
    expect(phase(messages)).toBe("running");
    expect(messages.at(-1)).toEqual({ type: "prompt_result", accepted: false });
    await writeFile(join(cwd, "settle"), "");
    await expect.poll(() => phase(messages)).toBe("idle");
    agent.snapshot();
    expect(messages.at(-1)).toMatchObject({
      type: "snapshot",
      entries: [
        { kind: "user", text: "settle" },
        { kind: "assistant", text: "片段" },
      ],
    });
  });
});

test("SESSION-02 等 Pi 接受提问后再发送中止", async () => {
  await withAgent(async (agent, cwd, messages) => {
    const prompt = agent.prompt("delayed");
    await expect
      .poll(() =>
        messages.some(
          (message) =>
            message.type === "entry" &&
            message.entry.kind === "notice" &&
            message.entry.text === "waiting for accept",
        ),
      )
      .toBe(true);
    const stop = agent.stop();
    expect(phase(messages)).toBe("stopping");
    await writeFile(join(cwd, "accept"), "");
    await Promise.all([prompt, stop]);
    expect(await readFile(join(cwd, "commands"), "utf8")).toBe(
      "get_state\nprompt\naccepted\nabort\n",
    );
    expect(phase(messages)).toBe("idle");
    expect(messages).toContainEqual(
      expect.objectContaining({
        type: "entry",
        entry: expect.objectContaining({ kind: "notice", text: "已停止。" }),
      }),
    );
  });
});

// Pi 1.6.0 在 session_start 返回后才读取 stdin，两条路径都先发 confirm。
// 保活时等到握手超时，事件循环空闲时进程自行退出 0。
test.each([
  { failure: "连接超时", otherFailure: "进程退出", keepAlive: true },
  { failure: "进程退出", otherFailure: "连接超时", keepAlive: false },
])(
  "T009 启动失败后保留诊断并清理连接（$failure）",
  async ({ failure, otherFailure, keepAlive }) => {
    const cwd = await mkdtemp(join(tmpdir(), "pi-startup-"));
    await writeFile(join(cwd, "blockStartup"), "");
    const releaseExit = () => writeFile(join(cwd, "releaseStartupExit"), "");
    const messages: HostToWebview[] = [];
    const agent = new AgentClient(createPiAgent(launch(cwd)), "fixture", (message) =>
      messages.push(structuredClone(message)),
    );
    const stderrText = "fixture startup waiting for confirm";

    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    const deadline = Date.now() + 30_000;
    const starting = agent.start();
    const child = vi.mocked(spawn).mock.results.at(-1)?.value as ChildProcessWithoutNullStreams;
    let exited = false;
    const closed = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(
      (resolve) => {
        child.once("close", (code, signal) => {
          exited = true;
          resolve({ code, signal });
        });
      },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += String(chunk)));
    child.stderr.on("data", (chunk) => (stderr += String(chunk)));

    try {
      await expect
        .poll(() => ({ stdout, stderr }))
        .toMatchObject({
          stdout: expect.stringContaining('"method":"confirm"'),
          stderr: expect.stringContaining(stderrText),
        });
      expect(phase(messages)).toBe("starting");
      expect(exited).toBe(false);

      if (keepAlive) {
        // expect.poll 也会推进虚拟时钟，握手时限从 start() 计算。
        await vi.advanceTimersByTimeAsync(deadline - Date.now() - 1);
        expect(phase(messages)).toBe("starting");
        await vi.advanceTimersByTimeAsync(1);
      } else {
        await releaseExit();
        await closed;
      }
      await starting;

      agent.snapshot();
      const snapshot = messages.findLast((message) => message.type === "snapshot")!;
      expect(snapshot.status.phase).toBe("offline");
      expect(snapshot.status.dialog).toBeUndefined();
      expect(snapshot.status.model).toBeUndefined();
      expect.soft(snapshot.status.startupDiagnostic).toEqual({
        kind: keepAlive ? "timeout" : "process_exit",
        stderr: stderrText,
        uiMethods: ["confirm"],
      });

      // 模拟在断开前已排队、断开后才交付的旧连接事件。
      const count = messages.length;
      child.stdout.emit(
        "data",
        '{"type":"extension_ui_request","id":"late-startup","method":"notify","message":"旧连接的通知"}\n',
      );
      expect(messages).toHaveLength(count);
      agent.snapshot();
      expect(messages.at(-1)).toEqual(snapshot);

      const released = vi.fn();
      const releasing = agent.waitForExit().then(released);
      if (keepAlive) {
        await Promise.resolve();
        expect(released).not.toHaveBeenCalled();
        expect(exited).toBe(false);
        await releaseExit();
      }
      await releasing;
      expect(exited).toBe(true);
      expect(await closed).toEqual({ code: 0, signal: null });

      const diagnostic = snapshot.status.message ?? "";
      const summary = diagnostic.replace(stderrText, "");
      expect.soft(diagnostic).toContain(stderrText);
      expect.soft(summary).toContain(failure);
      if (!keepAlive) expect.soft(summary).toContain("（0）");
      expect.soft(summary).not.toContain(otherFailure);
      expect.soft(summary).toMatch(/\bconfirm\b/);
    } finally {
      vi.useRealTimers();
      if (!exited) await releaseExit();
      await closed;
      await starting;
      agent.dispose();
      await rm(cwd, { recursive: true, force: true });
    }
  },
);
