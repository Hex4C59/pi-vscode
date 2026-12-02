// 会话集成测试：从公开方法验证恢复、轮次状态和停止时序。
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setImmediate as flushIo } from "node:timers/promises";
import { expect, test, vi } from "vitest";
import { createPiAgent } from "../../src/host/pi/piAgent";
import { ChatSession, type SessionStatus, type SessionUpdate } from "../../src/session/chatSession";
import type { AgentEvent, AgentPort } from "../../src/session/agentPort";
import {
  createSettingsFixture,
  type SettingsConnection,
  type SettingsState,
} from "../fixtures/settingsSession";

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
    fileExists: existsSync,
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

type SettingsApi = {
  getSnapshot(): unknown;
  readSettings(): Promise<{
    sessionId: string;
    model?: { provider: string; id: string };
    models: Array<{ provider: string; id: string }>;
    thinkingLevels: string[];
  }>;
  setModel(model: { provider: string; id: string }): Promise<unknown>;
  setThinkingLevel(level: string): Promise<unknown>;
};

function settingsApi(session: ChatSession) {
  return session as unknown as SettingsApi;
}

async function connectSettings(
  session: ChatSession,
  fixture: ReturnType<typeof createSettingsFixture>,
) {
  const connecting = session.connect();
  await flushIo();
  fixture.connections[0]!.resolveState();
  await flushIo();
  fixture.connections[0]!.resolveEntries();
  await connecting;
}

test("SETTINGS-01 读取设置、同步 Pi 确认值并拒绝未知选择", async () => {
  const fixture = createSettingsFixture();
  const session = new ChatSession({
    workspace: { name: "fixture", path: "/workspace" },
    initialTarget: { kind: "file", path: "/sessions/a.jsonl" },
    openPort: () => fixture.port,
    remember: () => {},
  });
  try {
    await connectSettings(session, fixture);
    expect(settingsApi(session).getSnapshot, "会话应提供同步快照").toBeTypeOf("function");
    expect(settingsApi(session).readSettings, "会话应提供设置读取").toBeTypeOf("function");
    expect(settingsApi(session).setModel, "会话应提供模型设置").toBeTypeOf("function");
    expect(settingsApi(session).setThinkingLevel, "会话应提供档位设置").toBeTypeOf("function");
    expect(settingsApi(session).getSnapshot()).toMatchObject({
      status: { model: { provider: "fixture", id: "plain" }, thinkingLevel: "off" },
    });

    const reading = settingsApi(session).readSettings();
    await flushIo();
    fixture.connections[0]!.resolveState();
    const candidates = await reading;
    expect(candidates).toEqual({
      sessionId: "session-a",
      model: { provider: "fixture", id: "plain" },
      models: fixture.models,
      thinkingLevels: ["off"],
    });
    expect(fixture.connections[0]!.calls).toEqual([
      "get_state",
      "get_entries",
      "get_commands",
      "get_state",
      "list_models",
      "list_thinking_levels",
    ]);

    await expect(
      settingsApi(session).setThinkingLevel("high"),
      "普通模型不能选择未提供的档位",
    ).rejects.toThrow("high");
    expect(fixture.connections[0]!.calls).not.toContain("set_thinking_level");

    const changing = settingsApi(session).setModel({ provider: "fixture", id: "reasoning" });
    await flushIo();
    expect(fixture.connections[0]!.calls.filter((call) => call === "list_models")).toHaveLength(2);
    fixture.connections[0]!.resolveModel({ provider: "fixture", id: "reasoning" });
    await flushIo();
    fixture.connections[0]!.resolveState();
    const changed = await changing;
    expect(changed).toMatchObject({
      sessionId: "session-a",
      model: { provider: "fixture", id: "reasoning" },
      thinkingLevels: ["off", "low", "medium", "high"],
    });
    expect(settingsApi(session).getSnapshot()).toMatchObject({
      status: {
        model: { provider: "fixture", id: "reasoning" },
        thinkingLevel: "high",
        session: { id: "session-a" },
      },
    });

    const level = settingsApi(session).setThinkingLevel("low");
    await flushIo();
    fixture.connections[0]!.resolveLevel("low");
    await flushIo();
    fixture.connections[0]!.resolveState();
    await expect(level).resolves.toMatchObject({
      model: { provider: "fixture", id: "reasoning" },
      thinkingLevels: ["off", "low", "medium", "high"],
    });
    expect(settingsApi(session).getSnapshot()).toMatchObject({ status: { thinkingLevel: "low" } });
  } finally {
    session.dispose();
  }
});

test("SETTINGS-01 RPC 失败保留确认值，忙时拒绝第二次设置", async () => {
  const fixture = createSettingsFixture();
  const session = new ChatSession({
    workspace: { name: "fixture", path: "/workspace" },
    initialTarget: { kind: "file", path: "/sessions/a.jsonl" },
    openPort: () => fixture.port,
    remember: () => {},
  });
  try {
    await connectSettings(session, fixture);
    expect(settingsApi(session).getSnapshot).toBeTypeOf("function");
    expect(settingsApi(session).setModel).toBeTypeOf("function");
    expect(settingsApi(session).setThinkingLevel).toBeTypeOf("function");
    const changing = settingsApi(session).setModel({ provider: "fixture", id: "reasoning" });
    await flushIo();
    await expect(
      settingsApi(session).setThinkingLevel("low"),
      "设置期间不接受第二次操作",
    ).rejects.toThrow();
    expect(fixture.connections[0]!.calls).not.toContain("set_thinking_level");
    fixture.connections[0]!.resolveModel(
      { provider: "fixture", id: "reasoning" },
      "Pi 拒绝了模型变更",
    );
    await expect(changing).rejects.toThrow("Pi 拒绝了模型变更");
    expect(settingsApi(session).getSnapshot()).toMatchObject({
      status: {
        phase: "idle",
        model: { provider: "fixture", id: "plain" },
        thinkingLevel: "off",
      },
    });
  } finally {
    session.dispose();
  }
});

test("SETTINGS-01 会话改变后刷新候选，旧连接结果不覆盖新会话", async () => {
  const fixture = createSettingsFixture();
  const session = new ChatSession({
    workspace: { name: "fixture", path: "/workspace" },
    initialTarget: { kind: "file", path: "/sessions/a.jsonl" },
    openPort: () => fixture.port,
    remember: () => {},
  });
  try {
    await connectSettings(session, fixture);
    expect(settingsApi(session).getSnapshot).toBeTypeOf("function");
    expect(settingsApi(session).readSettings).toBeTypeOf("function");
    expect(settingsApi(session).setModel).toBeTypeOf("function");
    const stale = settingsApi(session).readSettings();
    await flushIo();
    // 设置等待期间由 Pi 发出新会话状态，模拟扩展命令或运行时切换。
    const switchedState = {
      ...fixture.connections[0]!.state(),
      sessionId: "session-b",
      sessionFile: "/sessions/b.jsonl",
      model: { provider: "fixture", id: "reasoning" },
      thinkingLevel: "medium",
    };
    fixture.connections[0]!.emit({ type: "state", state: switchedState as SettingsState });
    await expect(stale).rejects.toThrow();
    // 已中止的旧请求仍在 Pi 侧排队，先结算它，避免占用下一条状态请求。
    fixture.connections[0]!.resolveState();
    expect(settingsApi(session).getSnapshot()).toMatchObject({
      status: {
        session: { id: "session-b" },
        model: { provider: "fixture", id: "reasoning" },
        thinkingLevel: "medium",
      },
    });

    const reading = settingsApi(session).readSettings();
    await flushIo();
    fixture.connections[0]!.resolveState();
    await expect(reading).resolves.toEqual({
      sessionId: "session-b",
      model: { provider: "fixture", id: "reasoning" },
      models: fixture.models,
      thinkingLevels: ["off", "low", "medium", "high"],
    });

    const changing = settingsApi(session).setModel({ provider: "fixture", id: "plain" });
    await flushIo();
    session.dispose();
    fixture.connections[0]!.resolveModel({ provider: "fixture", id: "plain" });
    await expect(changing).rejects.toThrow();
    // 断开后保留会话身份，但不保留已失效的模型。
    expect(settingsApi(session).getSnapshot()).toMatchObject({
      status: { session: { id: "session-b" }, model: undefined },
    });
  } finally {
    session.dispose();
  }
});

test("SETTINGS-01 同一连接内会话变化后，旧设置完成不能覆盖新状态", async () => {
  const fixture = createSettingsFixture();
  const session = new ChatSession({
    workspace: { name: "fixture", path: "/workspace" },
    initialTarget: { kind: "file", path: "/sessions/a.jsonl" },
    openPort: () => fixture.port,
    remember: () => {},
  });
  try {
    await connectSettings(session, fixture);
    expect(settingsApi(session).getSnapshot).toBeTypeOf("function");
    expect(settingsApi(session).setModel).toBeTypeOf("function");
    const changing = settingsApi(session).setModel({ provider: "fixture", id: "reasoning" });
    await flushIo();
    // Pi 在设置操作完成前已切到另一条会话，模拟当前连接交付的新身份。
    const current: SettingsState = fixture.connections[0]!.state();
    const switched: SettingsState = {
      ...current,
      sessionId: "session-b",
      sessionFile: "/sessions/b.jsonl",
      model: { provider: "fixture", id: "reasoning" },
      thinkingLevel: "medium",
    };
    fixture.connections[0]!.emit({ type: "state", state: switched });
    const snapshot = settingsApi(session).getSnapshot() as { status: unknown };
    expect(snapshot.status).toMatchObject({
      session: { id: "session-b" },
      model: { provider: "fixture", id: "reasoning" },
      thinkingLevel: "medium",
    });
    fixture.connections[0]!.resolveModel({ provider: "fixture", id: "reasoning" });
    await expect(changing).rejects.toThrow();
    expect(settingsApi(session).getSnapshot()).toMatchObject({
      status: { session: { id: "session-b" }, thinkingLevel: "medium" },
    });
  } finally {
    session.dispose();
  }
});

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
    const rejected = await session.submitPrompt("不能提前发送");
    expect(phase(messages)).toBe("running");
    expect(rejected).toBe(false);
    expect(messages).not.toContainEqual(expect.objectContaining({ type: "prompt_result" }));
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
      // 停止全部要在提问被接受后先清空队列，再中止本轮。
      "get_state\nget_entries\nget_commands\nprompt\naccepted\nclear_queue\nabort\n",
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

test("SESSION-07 Pi 拒绝提问后恢复空闲且可继续提问", async () => {
  await withSession(async (session, _, messages) => {
    await expect(session.submitPrompt("reject")).resolves.toBe(false);
    expect(phase(messages)).toBe("idle");
    expect(session.getSnapshot().entries.at(-1)).toMatchObject({
      kind: "error",
      text: expect.stringContaining("fixture rejected prompt"),
    });
    await expect(session.submitPrompt("下一条提问")).resolves.toBe(true);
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
      status: {
        phase: "idle",
        session: { id: "fixture-session" },
        model: { provider: "test", id: "local" },
      },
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
function createSwitchFixture(historyGate?: Promise<void>) {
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

  const connection: SettingsConnection = {
    getState: () =>
      Promise.resolve({
        model: { provider: "fixture", id: "local" },
        thinkingLevel: "off",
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
    steer: () => Promise.resolve("queued" as const),
    followUp: () => Promise.resolve("queued" as const),
    clearQueue: () => Promise.resolve({ steering: [], followUp: [] }),
    stop: () => Promise.resolve(),
    newSession() {
      newCalls += 1;
      current = empty;
      sessionName = undefined;
      return Promise.resolve({ cancelled: false });
    },
    listModels: () => Promise.resolve([]),
    setModel: (model) => Promise.resolve(model),
    listThinkingLevels: () => Promise.resolve(["off"]),
    setThinkingLevel: () => Promise.resolve(),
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
      async list() {
        listCalls.push(Date.now());
        await historyGate;
        return [a, b].map((item) => ({
          path: item.path,
          id: item.id,
          firstMessage: item.entries[0] ?? "",
          messageCount: item.entries.length,
          modified: new Date(0).toISOString(),
        }));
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

test("新建等待覆盖身份和记录同步，过期回执与返回操作不会解锁下一次新建", async () => {
  const fixture = createSettingsFixture();
  const session = new ChatSession({
    initialTarget: { kind: "continue" },
    openPort: () => fixture.port,
    remember: () => {},
  });
  try {
    await connectSettings(session, fixture);
    const first = session.newSession();
    await flushIo();
    const firstId = session.getSnapshot().status.pendingNewSessionId!;
    expect(firstId).toEqual(expect.any(Number));
    const firstConnection = fixture.connections[0]!;
    firstConnection.resolveState({ ...firstConnection.state(), sessionId: "unconfirmed" });
    await flushIo();
    expect(session.getSnapshot().status).toMatchObject({
      pendingNewSessionId: firstId,
      session: { id: "session-a" },
      actions: { canChangeSettings: false },
    });

    await session.returnToSession(firstId + 1);
    expect(firstConnection.calls).not.toContain("dispose");
    const returning = session.returnToSession(firstId);
    await flushIo();
    const current = fixture.connections[1]!;
    current.resolveState();
    await flushIo();
    current.resolveEntries();
    await returning;

    const second = session.newSession();
    await flushIo();
    const secondId = session.getSnapshot().status.pendingNewSessionId!;
    expect(secondId).not.toBe(firstId);
    firstConnection.resolveEntries();
    await first;
    await session.returnToSession(firstId);
    expect(current.calls).not.toContain("dispose");
    expect(session.getSnapshot().status).toMatchObject({
      pendingNewSessionId: secondId,
      session: { id: "session-a" },
      actions: { canPrompt: false },
    });
    current.resolveState({ ...current.state(), sessionId: "confirmed" });
    await flushIo();
    current.resolveEntries();
    await second;
    expect(session.getSnapshot().status).toMatchObject({
      phase: "idle",
      session: { id: "confirmed" },
      actions: { canPrompt: true, canChangeSettings: true },
    });
    expect(session.getSnapshot().status.pendingNewSessionId).toBeUndefined();
  } finally {
    session.dispose();
  }
});

test("NEW-EMPTY-01 欢迎页使用已就绪的空会话，显式新建获得独立 ID", async () => {
  await withSession(async (session, cwd, updates) => {
    const before = session.getSnapshot().status.session!.id;
    updates.length = 0;
    await session.newSession(true);
    expect(session.getSnapshot().status.session?.id).toBe(before);
    expect(await readFile(join(cwd, "commands"), "utf8")).not.toContain("new_session");
    expect(
      updates.some(
        (update) => update.type === "status" && update.status.pendingNewSessionId !== undefined,
      ),
    ).toBe(false);
    await session.newSession();
    expect(session.getSnapshot().status.session?.id).not.toBe(before);
  });
});

test.each(["命名", "已保存", "后台消息", "隐藏记录", "插件待应用"])(
  "NEW-EMPTY-02 %s 的会话走 Pi 正常新建",
  async (kind) => {
    await withSession(async (session, cwd) => {
      const before = session.getSnapshot().status.session!.id;
      if (kind === "命名") await session.renameSession(async () => "项目");
      if (kind === "已保存") await writeFile(join(cwd, "fixture-session.jsonl"), "");
      if (kind === "后台消息") await writeFile(join(cwd, "message-count"), "1");
      if (kind === "隐藏记录")
        await writeFile(
          join(cwd, "entries.json"),
          JSON.stringify({
            leafId: "note",
            entries: [
              { type: "custom", id: "note", parentId: null, customType: "extension-state" },
            ],
          }),
        );
      if (kind === "插件待应用") session.markPluginsPending();
      await session.newSession(true);
      expect(session.getSnapshot().status.session?.id).not.toBe(before);
    });
  },
);

test("SESSION-PICK 历史仍在读取时就能打开并取消选择器", async () => {
  let finish = () => {};
  const fixture = createSwitchFixture(
    new Promise<void>((resolve) => {
      finish = resolve;
    }),
  );
  try {
    await fixture.session.connect();
    let opened = false;
    const choosing = fixture.session.pickSession(async () => {
      opened = true;
      return undefined;
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(opened).toBe(true);
    await choosing;
    expect(fixture.session.getSnapshot().status.phase).toBe("idle");
    expect(fixture.switchCalls).toEqual([]);
  } finally {
    finish();
    fixture.session.dispose();
  }
});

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

    const choosing = session.pickSession(async (loading) => {
      const sessions = await loading;
      expect(sessions.map((item) => item.id)).toEqual(["session-a", "session-b"]);
      return sessions[0];
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(fixture.switchCalls).toEqual(["/sessions/a.jsonl"]);

    // 打开选择器和切换挂起期间，第二个操作不能写向 Pi。
    const secondPick = session.pickSession(async () => undefined);
    await session.newSession();
    const rejected = await session.submitPrompt("working 时不能发送");
    expect(fixture.switchCalls).toHaveLength(1);
    expect(fixture.listCalls).toHaveLength(1);
    expect(fixture.calls().newCalls).toBe(1);
    expect(fixture.prompts).toEqual([]);
    expect(rejected).toBe(false);
    expect(messages).not.toContainEqual(expect.objectContaining({ type: "prompt_result" }));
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
  const api = session as ChatSession & { getSnapshot(): unknown };
  expect(api.getSnapshot, "会话应提供同步快照").toBeTypeOf("function");
  const snapshot = api.getSnapshot() as {
    status: { phase: SessionStatus["phase"]; session?: { id: string; name?: string } };
    entries: Array<{ kind: string; text?: string }>;
  };
  return {
    phase: snapshot.status.phase,
    session: snapshot.status.session,
    entries: snapshot.entries.flatMap((entry) =>
      entry.kind === "user" || entry.kind === "assistant" ? [entry.text ?? ""] : [],
    ),
  };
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
