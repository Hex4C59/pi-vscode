// 会话属性测试：用可控连接生成轮次和会话事件，验证状态与快照时序。
import { setImmediate as flushIo } from "node:timers/promises";
import fc from "fast-check";
import { expect, test } from "vitest";
import { ChatSession, type SessionStatus, type SessionUpdate } from "../../src/session/chatSession";
import type {
  AgentConnection,
  AgentEvent,
  AgentPort,
  AgentState,
  AgentUiRequest,
  PromptDisposition,
} from "../../src/session/agentPort";

const idleState: AgentState = {
  model: { provider: "fixture", id: "local" },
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
  const state = deferred<AgentState>();
  const acceptances: Deferred<PromptDisposition>[] = [];
  const stops: Deferred<void>[] = [];
  const exit = deferred<void>();
  let emit: (event: AgentEvent) => void = () => {};
  const connection: AgentConnection = {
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
      const operations: Promise<void>[] = [];
      const expectAccepted = () =>
        expect(messages.at(-1)).toEqual({ type: "prompt_result", accepted: true });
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
        expect(port.commands()).toEqual(["get_state", "get_entries"]);
        expectPhase("idle", "握手完成");

        const prompting = send(`问题 ${text}`);
        const initialCommands = ["get_state", "get_entries", "prompt"];
        expect(port.commands()).toEqual(initialCommands);
        type Checkpoint = [name: string, deliver: () => void | Promise<void>];
        const steps: Checkpoint[] = [
          ["提问接受前", () => {}],
          [
            "提问接受后",
            async () => {
              port.acceptPrompt();
              await prompting;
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
          await again;
          expect(messages.at(-1), checkpoint).toEqual({ type: "prompt_result", accepted: false });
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
              if (actionAt === 0) {
                expect(messages.at(-2), "断开时释放草稿的发送锁").toEqual({
                  type: "prompt_result",
                  accepted: false,
                });
              }
            } else {
              agent.dispose();
            }
            port.end();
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
            await prompting;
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
        await next;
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
      const state = deferred<AgentState>();
      const acceptances: Deferred<PromptDisposition>[] = [];
      const answers: AnswerCall[] = [];
      const prompts: string[] = [];
      const connection: AgentConnection = {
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
        stop: () => Promise.resolve(),
        newSession: () => Promise.resolve({ cancelled: false }),
        listModels: () => Promise.resolve([]),
        setModel: (model) => Promise.resolve(model),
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
        expect(messages.some((message) => message.type === "prompt_result")).toBe(false);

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
        expect(messages.filter((message) => message.type === "prompt_result").at(-1)).toEqual({
          type: "prompt_result",
          accepted: true,
        });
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
      await command;
      expect(messages.filter((message) => message.type === "prompt_result").at(-1)).toEqual({
        type: "prompt_result",
        accepted: true,
      });
      agent.snapshot();
      const idle = messages.at(-1);
      expect(idle?.type === "snapshot" && idle.status.phase).toBe("idle");

      const next = agent.submitPrompt("下一条普通提问");
      expect(sessions[0].prompts).toEqual(["运行失败命令", "下一条普通提问"]);
      sessions[0].accept("started");
      await next;
      expect(messages.filter((message) => message.type === "prompt_result").at(-1)).toEqual({
        type: "prompt_result",
        accepted: true,
      });
    }),
    {
      numRuns: 300,
      seed: seed === undefined ? undefined : Number(seed),
      path,
      endOnFailure: path !== undefined,
    },
  );
});
