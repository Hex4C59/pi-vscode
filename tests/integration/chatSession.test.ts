// 会话集成测试：从公开方法验证恢复、轮次状态和停止时序。
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test, vi } from "vitest";
import { createPiAgent } from "../../src/host/pi/piAgent";
import { ChatSession, type SessionStatus, type SessionUpdate } from "../../src/session/chatSession";

vi.mock("node:child_process", { spy: true });

const cli = resolve("tests/fixtures/fake-pi.cjs");

/** 用受控的假 Pi 组装启动参数，cwd 由用例指定。 */
const launch = (cwd: string) => ({
  nodePath: "node",
  args: [cli, "--mode", "rpc", "--continue"],
  cwd,
  env: process.env,
});

async function withSession(
  run: (session: ChatSession, cwd: string, messages: SessionUpdate[]) => Promise<void>,
) {
  const cwd = await mkdtemp(join(tmpdir(), "pi-session-"));
  const messages: SessionUpdate[] = [];
  const session = new ChatSession({
    workspace: { name: "fixture", path: cwd },
    initialTarget: { kind: "continue" },
    openPort: () => createPiAgent(launch(cwd)),
    remember: () => {},
  });
  session.subscribe((message) => messages.push(structuredClone(message)));
  try {
    await session.connect();
    await run(session, cwd, messages);
  } finally {
    // 释放测试子进程正在等待的文件信号，让它可以正常退出。
    await Promise.all([writeFile(join(cwd, "accept"), ""), writeFile(join(cwd, "settle"), "")]);
    session.dispose();
    await session.waitForExit();
    await rm(cwd, { recursive: true, force: true });
  }
}

const phase = (messages: SessionUpdate[]) =>
  messages.findLast((message) => message.type === "status" || message.type === "snapshot")?.status
    .phase as SessionStatus["phase"] | undefined;

test("SESSION-01 直到 agent_settled 才可再发送，重开能恢复两条记录", async () => {
  await withSession(async (session, cwd, messages) => {
    await session.submitPrompt("settle");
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
    await session.submitPrompt("不能提前发送");
    expect(phase(messages)).toBe("running");
    expect(messages.at(-1)).toEqual({ type: "prompt_result", accepted: false });
    await writeFile(join(cwd, "settle"), "");
    await expect.poll(() => phase(messages)).toBe("idle");
    session.snapshot();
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
  await withSession(async (session, cwd, messages) => {
    const prompt = session.submitPrompt("delayed");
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
    const stop = session.stop();
    expect(phase(messages)).toBe("stopping");
    await writeFile(join(cwd, "accept"), "");
    await Promise.all([prompt, stop]);
    expect(await readFile(join(cwd, "commands"), "utf8")).toBe(
      "get_state\nget_entries\nprompt\naccepted\nabort\n",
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

test("SESSION-03 用 getEntries 恢复会话身份、模型和活跃历史，旧连接事件不改新快照", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-session-"));
  const entries = [
    {
      type: "message",
      id: "a1",
      parentId: null,
      message: { role: "user", content: "恢复的问题", timestamp: 1 },
    },
    {
      type: "message",
      id: "a2",
      parentId: "a1",
      message: {
        role: "assistant",
        content: [{ type: "text", text: "恢复的回复" }],
        stopReason: "stop",
        timestamp: 2,
      },
    },
  ];
  await writeFile(join(cwd, "entries.json"), JSON.stringify({ entries, leafId: "a2" }));
  const messages: SessionUpdate[] = [];
  const session = new ChatSession({
    workspace: { name: "fixture", path: cwd },
    initialTarget: { kind: "continue" },
    openPort: () => createPiAgent(launch(cwd)),
    remember: () => {},
  });
  session.subscribe((message) => messages.push(structuredClone(message)));
  try {
    await session.connect();
    session.snapshot();
    const snapshot = messages.at(-1);
    expect(snapshot).toMatchObject({
      type: "snapshot",
      status: { phase: "idle", session: { id: "fixture-session" }, model: "test/local" },
      entries: [
        { kind: "user", text: "恢复的问题" },
        { kind: "assistant", text: "恢复的回复" },
      ],
    });

    const before = snapshot?.type === "snapshot" ? snapshot.entries : [];
    const child = vi.mocked(spawn).mock.results.at(-1)?.value as ChildProcessWithoutNullStreams;
    session.dispose();
    child.stdout.emit(
      "data",
      '{"type":"message_update","assistantMessageEvent":{"type":"text_delta","delta":"旧连接"}}\n',
    );
    session.snapshot();
    const after = messages.at(-1);
    expect(after?.type === "snapshot" ? after.entries : []).toEqual(before);
  } finally {
    session.dispose();
    await session.waitForExit();
    await rm(cwd, { recursive: true, force: true });
  }
});

// Pi 在 session_start 返回后才读取 stdin，两条路径都先发 confirm。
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
    const messages: SessionUpdate[] = [];
    const session = new ChatSession({
      workspace: { name: "fixture", path: cwd },
      initialTarget: { kind: "continue" },
      openPort: () => createPiAgent(launch(cwd)),
      remember: () => {},
    });
    session.subscribe((message) => messages.push(structuredClone(message)));
    const stderrText = "fixture startup waiting for confirm";

    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    const deadline = Date.now() + 30_000;
    const connecting = session.connect();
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
        // expect.poll 也会推进虚拟时钟，握手时限从 connect() 计算。
        await vi.advanceTimersByTimeAsync(deadline - Date.now() - 1);
        expect(phase(messages)).toBe("starting");
        await vi.advanceTimersByTimeAsync(1);
      } else {
        await releaseExit();
        await closed;
      }
      await connecting;

      session.snapshot();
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
      session.snapshot();
      expect(messages.at(-1)).toEqual(snapshot);

      const released = vi.fn();
      const releasing = session.waitForExit().then(released);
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
      await connecting;
      session.dispose();
      await rm(cwd, { recursive: true, force: true });
    }
  },
);
