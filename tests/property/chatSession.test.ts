// 会话属性测试：用可控连接生成轮次和会话事件，验证状态与快照时序。
import { setImmediate as flushIo } from "node:timers/promises";
import fc from "fast-check";
import { expect, test } from "vitest";
import { ChatSession, type SessionStatus, type SessionUpdate } from "../../src/session/chatSession";
import type {
  AgentEvent,
  AgentPort,
  AgentUiRequest,
  PromptDisposition,
} from "../../src/session/agentPort";
import type { SettingsConnection, SettingsState } from "../fixtures/settingsSession";

const idleState: SettingsState = {
  model: { provider: "fixture", id: "local" },
  thinkingLevel: "off",
  sessionId: "fixture-session",
  sessionFile: "/fixture/session.jsonl",
};
const scenarios = fc.record({
  text: fc.string({ unit: "grapheme", maxLength: 16 }),
  retryDelays: fc.array(fc.integer({ min: 1, max: 3_000 }), { maxLength: 2 }),
  action: fc.constantFrom("none", "stop", "exit", "dispose"),
  insertion: fc.nat(31),
});

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: Error) => void;
};

function createSession(port: AgentPort, messages: SessionUpdate[]) {
  const session = new ChatSession({
    workspace: { name: "fixture", path: "/fixture" },
    initialTarget: { kind: "continue" },
    openPort: () => port,
    remember: () => {},
  });
  session.subscribe((message) => messages.push(structuredClone(message)));
  return session;
}

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (error: Error) => void = () => {};
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

/** 记录会话对连接发出的每次操作，由用例逐个结算。 */
function createPort() {
  const calls: Array<{ op: string; text?: string; id?: string; value?: string | boolean | null }> =
    [];
  const state = deferred<SettingsState>();
  const acceptances: Deferred<PromptDisposition>[] = [];
  const stops: Deferred<void>[] = [];
  const exit = deferred<void>();
  let emit: (event: AgentEvent) => void = () => {};
  const connection: SettingsConnection = {
    getState() {
      calls.push({ op: "get_state" });
      return state.promise;
    },
    getEntries() {
      calls.push({ op: "get_entries" });
      return Promise.resolve({ entries: [], leafId: null });
    },
    switchSession(path) {
      calls.push({ op: "switch_session" });
      return Promise.resolve({ cancelled: path === "cancel" });
    },
    setSessionName(name) {
      calls.push({ op: "set_session_name", text: name });
      return Promise.resolve();
    },
    listCommands() {
      calls.push({ op: "get_commands" });
      return Promise.resolve([]);
    },
    submitPrompt(text) {
      calls.push({ op: "prompt", text });
      const acceptance = deferred<PromptDisposition>();
      acceptances.push(acceptance);
      return acceptance.promise;
    },
    steer: () => Promise.resolve("queued" as const),
    followUp: () => Promise.resolve("queued" as const),
    clearQueue: () => Promise.resolve({ steering: [], followUp: [] }),
    stop() {
      calls.push({ op: "abort" });
      const stopped = deferred<void>();
      stops.push(stopped);
      return stopped.promise;
    },
    newSession() {
      calls.push({ op: "new_session" });
      return Promise.resolve({ cancelled: false });
    },
    listModels() {
      calls.push({ op: "list_models" });
      return Promise.resolve([]);
    },
    setModel(model) {
      calls.push({ op: "set_model" });
      return Promise.resolve(model);
    },
    listThinkingLevels() {
      calls.push({ op: "list_thinking_levels" });
      return Promise.resolve(["off"]);
    },
    setThinkingLevel() {
      calls.push({ op: "set_thinking_level" });
      return Promise.resolve();
    },
    answerDialog(id, value) {
      calls.push({ op: "answer_dialog", id, value });
    },
    dispose() {
      calls.push({ op: "dispose" });
      return exit.promise;
    },
  };
  const port: AgentPort = {
    open(onEvent) {
      emit = onEvent;
      return connection;
    },
  };
  const fail = (error: Error) => {
    // 与真实端口一致：连接结束后未结算的请求以错误结束。
    for (const pending of [...acceptances, ...stops]) pending.reject(error);
    acceptances.length = 0;
    stops.length = 0;
  };
  return {
    port,
    calls: () => calls,
    /** 只看命令类调用，`dispose` 是断开本身，不算写向旧连接。 */
    commands: () => calls.map(({ op }) => op).filter((op) => op !== "dispose"),
    /** 只取会话发出的对话框应答，用来核对 ID、字段和条数。 */
    answers: () =>
      calls.flatMap(({ op, id, value }) =>
        op === "answer_dialog" ? [{ id: id!, value: value ?? null }] : [],
      ),
    acceptPrompt: () => acceptances.shift()?.resolve("started"),
    replyToStop: () => stops.shift()?.resolve(),
    resolveState: () => state.resolve(idleState),
    emit: (event: AgentEvent) => emit(event),
    /** 进程退出和窗口释放都会让仍在等待的请求失败。 */
    end: () => {
      fail(new Error("Pi 进程退出（0）。"));
      exit.resolve();
    },
  };
}

test("NEW-EMPTY-P01 连点新建只执行第一次意图，复用要求状态和历史均有明确确认", async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.array(fc.boolean(), { minLength: 1, maxLength: 12 }),
      fc.option(fc.boolean(), { nil: undefined }),
      fc.option(fc.boolean(), { nil: undefined }),
      fc.boolean(),
      async (clicks, idleWithoutMessages, initialSettingsOnly, saved) => {
        const fixture = createPort();
        let creations = 0;
        const session = new ChatSession({
          workspace: { name: "fixture", path: "/fixture" },
          initialTarget: { kind: "continue" },
          remember: () => {},
          fileExists: () => saved,
          openPort: () => ({
            open: (emit) => ({
              ...fixture.port.open(emit),
              getState: async () => ({ ...idleState, idleWithoutMessages }),
              getEntries: async () => ({ entries: [], leafId: null, initialSettingsOnly }),
              newSession: async () => {
                creations++;
                return { cancelled: true };
              },
            }),
          }),
        });
        try {
          await session.connect();
          await Promise.all(clicks.map((reuse) => session.newSession(reuse)));
          expect(creations).toBe(
            clicks[0] && idleWithoutMessages && initialSettingsOnly && !saved ? 0 : 1,
          );
          expect(session.getSnapshot().status).toMatchObject({
            phase: "idle",
            session: { id: idleState.sessionId },
          });
          expect(session.getSnapshot().status.pendingNewSessionId).toBeUndefined();
        } finally {
          session.dispose();
          fixture.end();
        }
      },
    ),
    { numRuns: 300 },
  );
});

test("T012 普通轮次结束后才可再发送，停止只写入仍有效的连接", async () => {
  const seed = process.env.FC_SEED;
  const path = process.env.FC_PATH;
  await fc.assert(
    fc.asyncProperty(scenarios, async ({ text, retryDelays, action, insertion }) => {
      const port = createPort();
      const messages: SessionUpdate[] = [];
      const agent = createSession(port.port, messages);
      const expectPhase = (phase: SessionStatus["phase"], checkpoint: string) => {
        agent.snapshot();
        expect(messages.at(-1), checkpoint).toMatchObject({ type: "snapshot", status: { phase } });
      };
      const operations: Promise<unknown>[] = [];
      const expectAccepted = () =>
        expect(messages).not.toContainEqual(expect.objectContaining({ type: "prompt_result" }));
      const send = (message: string) => {
        const operation = agent.submitPrompt(message);
        operations.push(operation);
        return operation;
      };
      const startRun = () => port.emit({ type: "agent_start" });
      const endRun = (error?: string) => port.emit({ type: "assistant_end", text: "", error });

      try {
        const starting = agent.connect();
        operations.push(starting);
        expect(port.commands()).toEqual(["get_state"]);
        port.resolveState();
        await starting;
        expect(port.commands()).toEqual(["get_state", "get_entries", "get_commands"]);
        expectPhase("idle", "握手完成");

        const prompting = send(`问题 ${text}`);
        const initialCommands = ["get_state", "get_entries", "get_commands", "prompt"];
        expect(port.commands()).toEqual(initialCommands);
        type Checkpoint = [name: string, deliver: () => void | Promise<void>];
        const steps: Checkpoint[] = [
          ["提问接受前", () => {}],
          [
            "提问接受后",
            async () => {
              port.acceptPrompt();
              await expect(prompting).resolves.toBe(true);
              expectAccepted();
            },
          ],
          ["agent_start", startRun],
          ...retryDelays.flatMap<Checkpoint>((delayMs, index) => [
            [`agent_end（重试 ${index + 1}，间隔 ${delayMs}ms）`, () => endRun(`429: ${text}`)],
            [`agent_start（重试 ${index + 1}）`, startRun],
          ]),
          ["agent_end", () => endRun()],
          ["agent_settled", () => port.emit({ type: "agent_settled", aborted: false })],
        ];
        const settledAt = steps.length - 1;
        const actionAt = action === "none" ? settledAt : insertion % steps.length;
        const stoppedAt = steps[actionAt][0];
        for (const [index, [checkpoint, deliver]] of steps.slice(0, actionAt + 1).entries()) {
          await deliver();
          if (index === settledAt) break;
          expectPhase("running", checkpoint);
          const again = send(`再次发送 ${index} ${text}`);
          expect(port.commands(), checkpoint).toEqual(initialCommands);
          await expect(again, checkpoint).resolves.toBe(false);
          expectAccepted();
        }

        if (action !== "none") {
          const stopping = agent.stop();
          operations.push(stopping);
          if (actionAt < settledAt) expectPhase("stopping", stoppedAt);
          if (actionAt === 0) {
            await flushIo();
            expect(port.commands(), "提问接受前不能中止").toEqual(initialCommands);
          }
          if (action === "exit" || action === "dispose") {
            if (action === "exit") {
              port.emit({ type: "process_exit", message: "Pi 进程退出（0）。" });
              expectPhase("offline", "子进程关闭");
            } else {
              agent.dispose();
            }
            port.end();
            // 断开使仍在等待的接受请求结算；回执交给发起调用，不进订阅。
            if (actionAt === 0) {
              await expect(prompting).resolves.toBe(false);
              expectAccepted();
            }
            const count = messages.length;
            // 连接已释放后，先前发出的提问回执仍可能晚到。
            if (actionAt === 0 && action === "dispose") port.acceptPrompt();
            await flushIo();
            expect(port.commands(), `断开后不得向旧连接写入（${stoppedAt}）`).toEqual(
              initialCommands,
            );
            expect(messages, "旧连接的提问回执不能修改侧栏").toHaveLength(count);
            return;
          }
          if (actionAt === 0) {
            port.acceptPrompt();
            await expect(prompting).resolves.toBe(true);
            expectAccepted();
          }
          if (actionAt < settledAt) {
            await flushIo();
            expect(port.commands(), "提问接受后向当前连接中止").toEqual([
              ...initialCommands,
              "abort",
            ]);
            port.emit({ type: "agent_settled", aborted: true });
            port.replyToStop();
          }
          await stopping;
        }

        expectPhase("idle", "轮次结束");
        const nextText = `下一轮 ${text}`;
        const next = send(nextText);
        expect(port.calls().at(-1)).toEqual({ op: "prompt", text: nextText });
        port.acceptPrompt();
        await expect(next).resolves.toBe(true);
        expectAccepted();
      } finally {
        port.end();
        await Promise.all(operations);
      }
    }),
    {
      numRuns: 300,
      seed: seed === undefined ? undefined : Number(seed),
      path,
      endOnFailure: path !== undefined,
    },
  );
});

type AnswerCall = { id: string; value: string | boolean | null };

/** 每次 open 都新建连接，用来观察断开重连后答复写到哪一条。 */
function createSessions() {
  const sessions: Array<{
    answers: AnswerCall[];
    prompts: string[];
    emit: (event: AgentEvent) => void;
    accept: (disposition: PromptDisposition) => void;
    resolveState: () => void;
  }> = [];
  const port: AgentPort = {
    open(onEvent) {
      const state = deferred<SettingsState>();
      const acceptances: Deferred<PromptDisposition>[] = [];
      const answers: AnswerCall[] = [];
      const prompts: string[] = [];
      const connection: SettingsConnection = {
        getState: () => state.promise,
        getEntries: () => Promise.resolve({ entries: [], leafId: null }),
        switchSession: () => Promise.resolve({ cancelled: false }),
        setSessionName: () => Promise.resolve(),
        listCommands: () => Promise.resolve([]),
        submitPrompt(text) {
          prompts.push(text);
          const acceptance = deferred<PromptDisposition>();
          acceptances.push(acceptance);
          return acceptance.promise;
        },
        steer: () => Promise.resolve("queued" as const),
        followUp: () => Promise.resolve("queued" as const),
        clearQueue: () => Promise.resolve({ steering: [], followUp: [] }),
        stop: () => Promise.resolve(),
        newSession: () => Promise.resolve({ cancelled: false }),
        listModels: () => Promise.resolve([]),
        setModel: (model) => Promise.resolve(model),
        listThinkingLevels: () => Promise.resolve(["off"]),
        setThinkingLevel: () => Promise.resolve(),
        answerDialog: (id, value) => {
          answers.push({ id, value });
        },
        dispose: () => Promise.resolve(),
      };
      sessions.push({
        answers,
        prompts,
        emit: onEvent,
        accept: (disposition) => acceptances.shift()?.resolve(disposition),
        resolveState: () => state.resolve(idleState),
      });
      return connection;
    },
  };
  return { port, sessions };
}

const dialogMethods = ["select", "confirm", "input", "editor"] as const;
type DialogMethod = (typeof dialogMethods)[number];

/** 四种合法提示，选项和预填内容都跟着生成值走。 */
function dialogRequest(id: string, method: DialogMethod, value: string): AgentUiRequest {
  switch (method) {
    case "select":
      return { id, method, title: "选择", options: [value, "其他"] };
    case "confirm":
      return { id, method, title: "确认", message: "继续？" };
    case "input":
      return { id, method, title: "输入", placeholder: "填写" };
    case "editor":
      return { id, method, title: "编辑", prefill: value };
  }
}

const dialogPlans = fc
  .record({
    method: fc.constantFrom(...dialogMethods),
    text: fc.string({ minLength: 1, maxLength: 8 }),
    bool: fc.boolean(),
    cancel: fc.boolean(),
    duplicates: fc.integer({ min: 0, max: 3 }),
    notify: fc.boolean(),
    rebuild: fc.boolean(),
    reconnect: fc.boolean(),
  })
  .map(({ method, text, bool, ...rest }) => ({
    ...rest,
    method,
    text,
    value: method === "confirm" ? bool : text,
  }));

test("T037 对话框在命令结算前只应答一次，断开后旧答复不生效", async () => {
  const seed = process.env.FC_SEED;
  const path = process.env.FC_PATH;
  await fc.assert(
    fc.asyncProperty(
      dialogPlans,
      async ({ method, text, value, cancel, duplicates, notify, rebuild, reconnect }) => {
        const { port, sessions } = createSessions();
        const messages: SessionUpdate[] = [];
        const agent = createSession(port, messages);
        const start = agent.connect();
        sessions[0].resolveState();
        await start;

        const command = agent.submitPrompt("运行扩展命令");
        const session = sessions[0];
        if (notify)
          session.emit({
            type: "extension_ui_request",
            request: { id: "notice-1", method: "notify", message: "后台通知" },
          });
        session.emit({
          type: "extension_ui_request",
          request: dialogRequest("req-1", method, text),
        });

        agent.snapshot();
        const pending = messages.at(-1);
        expect(pending?.type === "snapshot" && pending.status.dialog?.id).toBe("req-1");
        if (notify)
          expect(
            messages.some(
              (message) =>
                message.type === "snapshot" &&
                message.entries.some(
                  (entry) => entry.kind === "notice" && entry.text === "后台通知",
                ),
            ),
          ).toBe(true);

        const expected = cancel ? null : value;
        agent.answerDialog("req-1", expected);
        expect(session.answers).toEqual([{ id: "req-1", value: expected }]);
        expect(messages).not.toContainEqual(expect.objectContaining({ type: "prompt_result" }));

        for (let attempt = 0; attempt < duplicates; attempt++)
          agent.answerDialog("req-1", expected);
        agent.answerDialog("req-unknown", expected);
        expect(session.answers, "重复和失效答复不再写入").toHaveLength(1);

        if (rebuild) {
          agent.snapshot();
          const settled = messages.at(-1);
          expect(settled?.type === "snapshot" && settled.status.dialog).toBeFalsy();
        }

        if (reconnect) {
          session.emit({ type: "process_exit", message: "Pi 进程退出（0）。" });
          agent.answerDialog("req-1", expected);
          expect(session.answers, "断开后清掉待答项").toHaveLength(1);
          agent.snapshot();
          const offline = messages.at(-1);
          expect(offline?.type === "snapshot" && offline.status.phase).toBe("offline");
          expect(offline?.type === "snapshot" && offline.status.dialog).toBeFalsy();

          const before = messages.length;
          session.accept("handled");
          await command;
          await flushIo();
          expect(messages, "旧连接的结果不能修改新快照").toHaveLength(before);

          const again = agent.connect();
          sessions[1].resolveState();
          await again;
          sessions[1].emit({
            type: "extension_ui_request",
            request: dialogRequest("req-2", method, text),
          });
          agent.answerDialog("req-1", expected);
          expect(sessions[1].answers, "旧请求 ID 不能命中新提示").toEqual([]);
          agent.answerDialog("req-2", expected);
          expect(sessions[1].answers).toEqual([{ id: "req-2", value: expected }]);
          return;
        }

        session.accept("handled");
        await command;
        expect(messages).not.toContainEqual(expect.objectContaining({ type: "prompt_result" }));
        agent.snapshot();
        const settled = messages.at(-1);
        expect(settled?.type === "snapshot" && settled.status.phase).toBe("idle");
        expect(sessions[0].answers).toHaveLength(1);
      },
    ),
    {
      numRuns: 300,
      seed: seed === undefined ? undefined : Number(seed),
      path,
      endOnFailure: path !== undefined,
    },
  );
});

const errorPlans = fc.record({
  error: fc.string({ minLength: 1, maxLength: 16 }),
  source: fc.constantFrom("errors.ts", "hooks.ts"),
  event: fc.option(fc.constantFrom("command", "tool_result"), { nil: undefined }),
});

test("T037 extension_error 可见并保留来源，handled 后仍可继续提问", async () => {
  const seed = process.env.FC_SEED;
  const path = process.env.FC_PATH;
  await fc.assert(
    fc.asyncProperty(errorPlans, async ({ error, source, event }) => {
      const { port, sessions } = createSessions();
      const messages: SessionUpdate[] = [];
      const agent = createSession(port, messages);
      const start = agent.connect();
      sessions[0].resolveState();
      await start;

      const command = agent.submitPrompt("运行失败命令");
      sessions[0].emit({
        type: "extension_error",
        error,
        extensionPath: `/fixtures/${source}`,
        event,
      });

      const visible = () => {
        agent.snapshot();
        const last = messages.at(-1);
        const entries = last?.type === "snapshot" ? last.entries : [];
        return entries.flatMap((entry) => (entry.kind === "error" ? [entry.text] : []));
      };
      const errors = visible();
      expect(errors).toHaveLength(1);
      expect(errors[0]).toContain(error);
      expect(errors[0]).toContain(source);
      if (event) expect(errors[0]).toContain(event);

      sessions[0].accept("handled");
      await expect(command).resolves.toBe(true);
      expect(messages).not.toContainEqual(expect.objectContaining({ type: "prompt_result" }));
      agent.snapshot();
      const idle = messages.at(-1);
      expect(idle?.type === "snapshot" && idle.status.phase).toBe("idle");

      const next = agent.submitPrompt("下一条普通提问");
      expect(sessions[0].prompts).toEqual(["运行失败命令", "下一条普通提问"]);
      sessions[0].accept("started");
      await expect(next).resolves.toBe(true);
      expect(messages).not.toContainEqual(expect.objectContaining({ type: "prompt_result" }));
    }),
    {
      numRuns: 300,
      seed: seed === undefined ? undefined : Number(seed),
      path,
      endOnFailure: path !== undefined,
    },
  );
});

type SwitchSession = { id: string; path: string; entries: string[] };

/** 切换可控的端口，用来生成串行、取消、断开和重连顺序。 */
function createSwitchFixture(initial: "a" | "b") {
  const a: SwitchSession = { id: "session-a", path: "/sessions/a.jsonl", entries: ["A"] };
  const b: SwitchSession = { id: "session-b", path: "/sessions/b.jsonl", entries: ["B"] };
  let current = initial === "a" ? a : b;
  let emit: (event: AgentEvent) => void = () => {};
  const switchCalls: string[] = [];
  const pending: Array<{ path: string; resolve: (value: { cancelled: boolean }) => void }> = [];
  const openTargets: string[] = [];
  const prompts: string[] = [];
  const listCalls: number[] = [];
  let newCalls = 0;
  let disposed = 0;

  const history = (session: SwitchSession) => {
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
      }),
    getEntries: () => Promise.resolve(history(current)),
    switchSession(path) {
      switchCalls.push(path);
      return new Promise((resolve) => pending.push({ path, resolve }));
    },
    setSessionName: () => Promise.resolve(),
    listCommands: () => Promise.resolve([]),
    submitPrompt(text) {
      prompts.push(text);
      return Promise.resolve("handled");
    },
    steer: () => Promise.resolve("queued" as const),
    followUp: () => Promise.resolve("queued" as const),
    clearQueue: () => Promise.resolve({ steering: [], followUp: [] }),
    stop: () => Promise.resolve(),
    newSession() {
      newCalls += 1;
      current = { id: "session-empty", path: "/sessions/empty.jsonl", entries: [] };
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
  const session = new ChatSession({
    workspace: { name: "fixture", path: "/workspace" },
    history: {
      list() {
        listCalls.push(Date.now());
        return Promise.resolve(
          [a, b].map((item) => ({
            path: item.path,
            id: item.id,
            firstMessage: item.entries[0],
            messageCount: item.entries.length,
            modified: new Date(0).toISOString(),
          })),
        );
      },
    },
    initialTarget: { kind: "file", path: a.path },
    openPort: (target) => {
      openTargets.push(target.kind === "file" ? target.path : target.kind);
      return {
        open(onEvent) {
          emit = onEvent;
          return connection;
        },
      };
    },
    remember: () => {},
  });
  const messages: SessionUpdate[] = [];
  session.subscribe((message) => messages.push(structuredClone(message)));
  return {
    session,
    messages,
    a,
    b,
    switchCalls,
    listCalls,
    prompts,
    openTargets,
    newCalls: () => newCalls,
    disposed: () => disposed,
    emit: (event: AgentEvent) => emit(event),
    resolveSwitch: (index: number, cancelled: boolean, apply = !cancelled) => {
      const request = pending[index];
      const target = [a, b].find((item) => item.path === request.path);
      if (apply && target) current = target;
      request.resolve({ cancelled });
    },
  };
}

const switchPlans = fc.record({
  target: fc.constantFrom("a" as const, "b" as const),
  cancel: fc.boolean(),
  secondPick: fc.boolean(),
  send: fc.boolean(),
  newSession: fc.boolean(),
  disconnect: fc.boolean(),
  reconnect: fc.boolean(),
});

test("SESSION-P01 切换串行、取消保留快照，重连使用最后目标", async () => {
  const seed = process.env.FC_SEED;
  const path = process.env.FC_PATH;
  await fc.assert(
    fc.asyncProperty(
      switchPlans,
      async ({ target, cancel, secondPick, send, newSession, disconnect, reconnect }) => {
        const initial = target === "a" ? "b" : "a";
        const fixture = createSwitchFixture(initial);
        const { session, messages } = fixture;
        const initialSession = fixture[initial];
        const targetSession = fixture[target];
        try {
          await session.connect();
          const choosing = session.pickSession(async (sessions) =>
            (await sessions).find((item) => item.id === targetSession.id),
          );
          await flushIo();
          expect(fixture.switchCalls).toEqual([targetSession.path]);

          if (secondPick) await session.pickSession(async () => undefined);
          if (send) await expect(session.submitPrompt("切换中不能发送")).resolves.toBe(false);
          if (newSession) await session.newSession();
          expect(fixture.listCalls).toHaveLength(1);
          expect(fixture.switchCalls).toHaveLength(1);
          expect(fixture.newCalls()).toBe(0);
          expect(fixture.prompts).toEqual([]);
          if (send)
            expect(messages).not.toContainEqual(expect.objectContaining({ type: "prompt_result" }));

          if (disconnect) {
            fixture.emit({ type: "process_exit", message: "Pi 进程退出（0）。" });
            fixture.resolveSwitch(0, false, false);
            await choosing;
            expect(await snapshotSession(session)).toMatchObject({
              phase: "offline",
              id: initialSession.id,
              entries: initialSession.entries,
            });
            if (reconnect) {
              await session.connect();
              expect(fixture.openTargets.at(-1)).toBe(initialSession.path);
              expect(await snapshotSession(session)).toMatchObject({ id: initialSession.id });
            }
            return;
          }

          fixture.resolveSwitch(0, cancel);
          await choosing;
          const expected = cancel ? initialSession : targetSession;
          expect(await snapshotSession(session)).toMatchObject({
            phase: "idle",
            id: expected.id,
            entries: expected.entries,
          });

          const after = session.submitPrompt("切换后");
          await expect(after).resolves.toBe(true);
          expect(fixture.prompts).toEqual(["切换后"]);
          expect(await snapshotSession(session)).toMatchObject({
            id: expected.id,
            entries: [...expected.entries, "切换后"],
          });

          if (reconnect) {
            fixture.emit({ type: "process_exit", message: "Pi 进程退出（0）。" });
            await session.connect();
            expect(fixture.openTargets.at(-1)).toBe(expected.path);
            expect(await snapshotSession(session)).toMatchObject({ id: expected.id });
          }
        } finally {
          session.dispose();
        }
      },
    ),
    {
      numRuns: 300,
      seed: seed === undefined ? undefined : Number(seed),
      path,
      endOnFailure: path !== undefined,
    },
  );
});

type CommandSession = { id: string; path: string; entries: string[] };

/** 命令后刷新和改名用的可控连接，提问接受由用例决定。 */
function createCommandFixture() {
  const a: CommandSession = { id: "session-a", path: "/sessions/a.jsonl", entries: ["A"] };
  const b: CommandSession = { id: "session-b", path: "/sessions/b.jsonl", entries: ["B"] };
  let current = a;
  let name: string | undefined;
  let emit: (event: AgentEvent) => void = () => {};
  const acceptances: Array<(disposition: PromptDisposition) => void> = [];
  const setNames: string[] = [];
  let getEntriesCalls = 0;
  let disposed = 0;

  const history = (session: CommandSession) => {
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
        ...(name ? { sessionName: name } : {}),
      }),
    getEntries: () => {
      getEntriesCalls += 1;
      return Promise.resolve(history(current));
    },
    switchSession: () => Promise.resolve({ cancelled: false }),
    setSessionName: (value) => {
      setNames.push(value);
      name = value;
      return Promise.resolve();
    },
    listCommands: () => Promise.resolve([]),
    submitPrompt: () => new Promise((resolve) => acceptances.push(resolve)),
    steer: () => Promise.resolve("queued" as const),
    followUp: () => Promise.resolve("queued" as const),
    clearQueue: () => Promise.resolve({ steering: [], followUp: [] }),
    stop: () => Promise.resolve(),
    newSession: () => Promise.resolve({ cancelled: false }),
    listModels: () => Promise.resolve([]),
    setModel: (model) => Promise.resolve(model),
    listThinkingLevels: () => Promise.resolve(["off"]),
    setThinkingLevel: () => Promise.resolve(),
    answerDialog: () => undefined,
    dispose: () => {
      disposed += 1;
      return Promise.resolve();
    },
  };
  const session = new ChatSession({
    workspace: { name: "fixture", path: "/workspace" },
    initialTarget: { kind: "file", path: a.path },
    openPort: () => ({
      open(onEvent) {
        emit = onEvent;
        return connection;
      },
    }),
    remember: () => {},
  });
  return {
    session,
    a,
    b,
    setCurrent: (session: CommandSession, newName?: string) => {
      current = session;
      name = newName;
    },
    setName: (newName: string | undefined) => {
      name = newName;
    },
    accept: (disposition: PromptDisposition) => acceptances.shift()?.(disposition),
    emit: (event: AgentEvent) => emit(event),
    setNames,
    getEntriesCalls: () => getEntriesCalls,
    disposed: () => disposed,
  };
}

const commandPlans = fc.record({
  disposition: fc.constantFrom("handled" as const, "started" as const, "queued" as const),
  switchSession: fc.boolean(),
  nameChange: fc.boolean(),
  cancelRename: fc.boolean(),
  blankName: fc.boolean(),
  disconnect: fc.boolean(),
});

test("SESSION-P01 命令后只按 handled 刷新，改名区分取消和空白", async () => {
  const seed = process.env.FC_SEED;
  const path = process.env.FC_PATH;
  await fc.assert(
    fc.asyncProperty(
      commandPlans,
      async ({ disposition, switchSession, nameChange, cancelRename, blankName, disconnect }) => {
        const fixture = createCommandFixture();
        const { session } = fixture;
        try {
          await session.connect();
          const entriesBefore = fixture.getEntriesCalls();
          if (switchSession) fixture.setCurrent(fixture.b);
          if (nameChange) fixture.setName("命令改名");
          const command = session.submitPrompt("/command");
          if (disconnect) session.dispose();
          fixture.accept(disposition);
          await command;

          const snapshot = await snapshotSession(session);
          if (disconnect) {
            expect(snapshot).toMatchObject({ id: fixture.a.id });
            expect(fixture.getEntriesCalls()).toBe(entriesBefore);
            return;
          }

          if (disposition === "handled") {
            if (switchSession) {
              expect(snapshot).toMatchObject({ id: fixture.b.id, entries: ["B"] });
              expect(fixture.getEntriesCalls()).toBe(entriesBefore + 1);
            } else {
              expect(snapshot).toMatchObject({
                id: fixture.a.id,
                ...(nameChange ? { name: "命令改名" } : {}),
              });
              expect(fixture.getEntriesCalls()).toBe(entriesBefore);
            }
          } else {
            expect(snapshot).toMatchObject({ id: fixture.a.id });
            expect(fixture.getEntriesCalls()).toBe(entriesBefore);
            fixture.emit({ type: "agent_settled", aborted: false });
          }

          const nameBefore = snapshot?.name;
          const callsBefore = fixture.setNames.length;
          await session.renameSession(async () => {
            if (cancelRename) return undefined;
            if (blankName) return "   ";
            return "新名字";
          });
          const renamed = await snapshotSession(session);
          if (cancelRename || blankName) {
            expect(fixture.setNames).toHaveLength(callsBefore);
            expect(renamed?.name).toBe(nameBefore);
          } else {
            expect(fixture.setNames.at(-1)).toBe("新名字");
            expect(renamed?.name).toBe("新名字");
          }
        } finally {
          session.dispose();
        }
      },
    ),
    {
      numRuns: 300,
      seed: seed === undefined ? undefined : Number(seed),
      path,
      endOnFailure: path !== undefined,
    },
  );
});

async function snapshotSession(session: ChatSession) {
  const messages: SessionUpdate[] = [];
  const unsubscribe = session.subscribe((message) => messages.push(message));
  session.snapshot();
  unsubscribe();
  const snapshot = messages.at(-1);
  return snapshot?.type === "snapshot"
    ? {
        phase: snapshot.status.phase,
        id: snapshot.status.session?.id,
        name: snapshot.status.session?.name,
        entries: snapshot.entries.flatMap((entry) =>
          entry.kind === "user" || entry.kind === "assistant" ? [entry.text] : [],
        ),
      }
    : undefined;
}
