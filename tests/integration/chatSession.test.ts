// 会话集成测试：从公开方法验证恢复、轮次状态和停止时序。
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test, vi } from "vitest";
import { createPiAgent } from "../../src/host/pi/piAgent";
import { ChatSession, type SessionStatus, type SessionUpdate } from "../../src/session/chatSession";
import type { AgentConnection, AgentEvent, AgentPort } from "../../src/session/agentPort";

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

type SessionFixture = { id: string; path: string; entries: string[] };

/** 可控端口：切换请求可以挂起，用来观察串行和过期结果。 */
function createSwitchFixture() {
  const a: SessionFixture = { id: "session-a", path: "/sessions/a.jsonl", entries: ["A 的记录"] };
  const b: SessionFixture = { id: "session-b", path: "/sessions/b.jsonl", entries: ["B 的记录"] };
  const empty: SessionFixture = { id: "session-empty", path: "/sessions/empty.jsonl", entries: [] };
  let current = a;
  let sessionName: string | undefined;
  let emit: (event: AgentEvent) => void = () => {};
  const switchCalls: string[] = [];
  let getEntriesCalls = 0;
  const pendingSwitches: Array<{
    path: string;
    resolve: (result: { cancelled: boolean }) => void;
  }> = [];
  const prompts: string[] = [];
  const acceptances: Array<(disposition: "started" | "handled" | "queued") => void> = [];
  const listCalls: number[] = [];
  const remembers: string[] = [];
  let newCalls = 0;
  let disposed = 0;

  const history = (session: SessionFixture) => {
    const entries = session.entries.map((text, index) => ({
      type: "message" as const,
      id: `${session.id}-${index}`,
      parentId: index ? `${session.id}-${index - 1}` : null,
      message: { role: "user" as const, text },
    }));
    return { entries, leafId: entries.at(-1)?.id ?? null };
  };

  const connection: AgentConnection = {
    getState: () =>
      Promise.resolve({
        model: { provider: "fixture", id: "local" },
        sessionId: current.id,
        sessionFile: current.path,
        ...(sessionName ? { sessionName } : {}),
      }),
    getEntries: () => {
      getEntriesCalls += 1;
      return Promise.resolve(history(current));
    },
    switchSession(path) {
      switchCalls.push(path);
      return new Promise((resolve) => pendingSwitches.push({ path, resolve }));
    },
    setSessionName: () => Promise.resolve(),
    listCommands: () => Promise.resolve([]),
    submitPrompt(text) {
      prompts.push(text);
      return new Promise((resolve) => acceptances.push(resolve));
    },
    stop: () => Promise.resolve(),
    newSession() {
      newCalls += 1;
      current = empty;
      sessionName = undefined;
      return Promise.resolve({ cancelled: false });
    },
    listModels: () => Promise.resolve([]),
    setModel: (model) => Promise.resolve(model),
    answerDialog: () => undefined,
    dispose() {
      disposed += 1;
      return Promise.resolve();
    },
  };
  const port: AgentPort = {
    open(onEvent) {
      emit = onEvent;
      return connection;
    },
  };
  const session = new ChatSession({
    workspace: { name: "fixture", path: "/workspace" },
    history: {
      list() {
        listCalls.push(Date.now());
        return Promise.resolve(
          [a, b].map((item) => ({
            path: item.path,
            id: item.id,
            firstMessage: item.entries[0] ?? "",
            messageCount: item.entries.length,
            modified: new Date(0).toISOString(),
          })),
        );
      },
    },
    initialTarget: { kind: "file", path: a.path },
    openPort: () => port,
    remember: (target) => remembers.push(JSON.stringify(target)),
  });
  const messages: SessionUpdate[] = [];
  session.subscribe((message) => messages.push(structuredClone(message)));
  return {
    session,
    messages,
    a,
    b,
    empty,
    port: {
      emit: (event: AgentEvent) => emit(event),
      acceptPrompts: (disposition: "started" | "handled" | "queued" = "started") =>
        acceptances.shift()?.(disposition),
      setCurrent: (session: SessionFixture, name?: string) => {
        current = session;
        sessionName = name;
      },
      setName: (name: string | undefined) => {
        sessionName = name;
      },
      getEntriesCalls: () => getEntriesCalls,
      resolveSwitch: (index: number, cancelled = false) => {
        const pending = pendingSwitches[index];
        const target = [a, b, empty].find((item) => item.path === pending.path);
        if (!cancelled && target) current = target;
        pending.resolve({ cancelled });
      },
    },
    switchCalls,
    prompts,
    listCalls,
    remembers,
    calls: () => ({ newCalls, disposed }),
  };
}

test("SESSION-04 新建后恢复旧会话，切换串行且旧结果不写新快照", async () => {
  const fixture = createSwitchFixture();
  const { session, messages } = fixture;
  try {
    await session.connect();
    expect(await sessionSnapshot(session)).toMatchObject({
      session: { id: "session-a" },
      entries: ["A 的记录"],
    });

    await session.newSession();
    expect(await sessionSnapshot(session)).toMatchObject({
      session: { id: "session-empty" },
      entries: [],
    });
    expect(fixture.calls().newCalls).toBe(1);

    const choosing = session.pickSession(async (sessions) => {
      expect(sessions.map((item) => item.id)).toEqual(["session-a", "session-b"]);
      return sessions[0];
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(fixture.switchCalls).toEqual(["/sessions/a.jsonl"]);

    // 打开选择器和切换挂起期间，第二个操作不能写向 Pi。
    const secondPick = session.pickSession(async () => undefined);
    await session.newSession();
    await session.submitPrompt("working 时不能发送");
    expect(fixture.switchCalls).toHaveLength(1);
    expect(fixture.listCalls).toHaveLength(1);
    expect(fixture.calls().newCalls).toBe(1);
    expect(fixture.prompts).toEqual([]);
    expect(messages.filter((message) => message.type === "prompt_result").at(-1)).toEqual({
      type: "prompt_result",
      accepted: false,
    });
    await secondPick;

    fixture.port.resolveSwitch(0);
    await choosing;
    expect(await sessionSnapshot(session)).toMatchObject({
      session: { id: "session-a" },
      entries: ["A 的记录"],
    });

    // 已在当前会话时不再写一次切换。
    await session.switchTo("/sessions/a.jsonl", "session-a");
    expect(fixture.switchCalls).toHaveLength(1);

    const next = session.submitPrompt("下一条");
    fixture.port.acceptPrompts();
    await next;
    fixture.port.emit({ type: "agent_settled", aborted: false });
    expect(fixture.prompts).toEqual(["下一条"]);

    // 切换期间断开，迟到的结果不能替换当前快照。
    expect((await sessionSnapshot(session))?.phase).toBe("idle");
    const stale = session.switchTo("/sessions/b.jsonl", "session-b");
    await new Promise((resolve) => setImmediate(resolve));
    expect(fixture.switchCalls).toEqual(["/sessions/a.jsonl", "/sessions/b.jsonl"]);
    session.dispose();
    fixture.port.resolveSwitch(1);
    await stale;
    session.snapshot();
    expect(await sessionSnapshot(session)).toMatchObject({
      session: { id: "session-a" },
      entries: ["A 的记录", "下一条"],
    });
    expect(fixture.calls().disposed).toBe(1);
  } finally {
    session.dispose();
  }
});

async function sessionSnapshot(session: ChatSession) {
  const messages: SessionUpdate[] = [];
  const unsubscribe = session.subscribe((message) => messages.push(message));
  session.snapshot();
  unsubscribe();
  const snapshot = messages.at(-1);
  return snapshot?.type === "snapshot"
    ? {
        phase: snapshot.status.phase,
        session: snapshot.status.session,
        entries: snapshot.entries.flatMap((entry) =>
          entry.kind === "user" || entry.kind === "assistant" ? [entry.text] : [],
        ),
      }
    : undefined;
}

test("SESSION-05 Pi 取消切换时保留身份和历史", async () => {
  const fixture = createSwitchFixture();
  const { session } = fixture;
  try {
    await session.connect();
    const before = await sessionSnapshot(session);
    const entriesBefore = fixture.port.getEntriesCalls();
    const switching = session.switchTo(fixture.b.path, fixture.b.id);
    await new Promise((resolve) => setImmediate(resolve));
    expect(fixture.switchCalls).toEqual([fixture.b.path]);

    fixture.port.resolveSwitch(0, true);
    await switching;
    expect(await sessionSnapshot(session)).toMatchObject({
      phase: "idle",
      session: { id: fixture.a.id },
      entries: before?.entries,
    });
    expect(fixture.port.getEntriesCalls()).toBe(entriesBefore);
  } finally {
    session.dispose();
  }
});

test.each(["started", "queued"] as const)(
  "SESSION-06 %s 命令不刷新 Pi 扩展切换后的会话",
  async (disposition) => {
    const fixture = createSwitchFixture();
    const { session } = fixture;
    try {
      await session.connect();
      const command = session.submitPrompt("/switch");
      fixture.port.setCurrent(fixture.b);
      fixture.port.acceptPrompts("handled");
      await command;
      expect((await sessionSnapshot(session))?.session).toMatchObject({ id: fixture.b.id });
      expect(await sessionSnapshot(session)).toMatchObject({ entries: ["B 的记录"] });

      fixture.port.setName("命令改名");
      const rename = session.submitPrompt("/rename");
      fixture.port.acceptPrompts("handled");
      await rename;
      expect(await sessionSnapshot(session)).toMatchObject({
        session: { id: fixture.b.id, name: "命令改名" },
      });

      fixture.port.setCurrent(fixture.a);
      const entriesBefore = fixture.port.getEntriesCalls();
      const prompt = session.submitPrompt(`/${disposition}`);
      fixture.port.acceptPrompts(disposition);
      await prompt;
      expect((await sessionSnapshot(session))?.session).toMatchObject({ id: fixture.b.id });
      expect(fixture.port.getEntriesCalls()).toBe(entriesBefore);
      fixture.port.emit({ type: "agent_settled", aborted: false });
    } finally {
      session.dispose();
    }
  },
);
