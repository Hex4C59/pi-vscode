// 会话属性测试：用可控连接生成轮次事件，验证接受、收尾与断开的顺序。
import { setImmediate as flushIo } from "node:timers/promises";
import fc from "fast-check";
import { expect, test } from "vitest";
import { AgentClient } from "../../src/agentClient";
import type { ChatStatus, HostToWebview } from "../../src/protocol";
import type {
  AgentConnection,
  AgentEvent,
  AgentPort,
  AgentState,
  PromptDisposition,
} from "../../src/session/agentPort";

const idleState: AgentState = { model: { provider: "fixture", id: "local" } };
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
      const messages: HostToWebview[] = [];
      const agent = new AgentClient(port.port, "fixture", (message) => messages.push(message));
      const expectPhase = (phase: ChatStatus["phase"], checkpoint: string) => {
        agent.snapshot();
        expect(messages.at(-1), checkpoint).toMatchObject({ type: "snapshot", status: { phase } });
      };
      const operations: Promise<void>[] = [];
      const expectAccepted = () =>
        expect(messages.at(-1)).toEqual({ type: "prompt_result", accepted: true });
      const send = (message: string) => {
        const operation = agent.prompt(message);
        operations.push(operation);
        return operation;
      };
      const startRun = () => port.emit({ type: "agent_start" });
      const endRun = (error?: string) => port.emit({ type: "assistant_end", text: "", error });

      try {
        const starting = agent.start();
        operations.push(starting);
        expect(port.commands()).toEqual(["get_state"]);
        port.resolveState();
        await starting;
        expectPhase("idle", "握手完成");

        const prompting = send(`问题 ${text}`);
        const initialCommands = ["get_state", "prompt"];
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
