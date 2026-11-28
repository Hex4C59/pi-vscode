// 队列属性测试：生成提交流、队列事件与停止时机，验证阶段分流和停止顺序。
import fc from "fast-check";
import { expect, test } from "vitest";
import { ChatSession, type SessionUpdate } from "../../src/session/chatSession";
import type {
  AgentConnection,
  AgentEvent,
  AgentPort,
  AgentQueue,
  AgentState,
} from "../../src/session/agentPort";

const queueState: AgentState = {
  model: { provider: "fixture", id: "local" },
  thinkingLevel: "off",
  sessionId: "queue-session",
  sessionFile: "/fixture/queue.jsonl",
};

type Mode = "prompt" | "steer" | "follow_up";

type Step = { kind: "submit"; mode: Mode; text: string } | { kind: "start" } | { kind: "settle" };

const stepsArbitrary: fc.Arbitrary<Step> = fc.oneof(
  fc.record({
    kind: fc.constant("submit" as const),
    mode: fc.constantFrom<Mode>("prompt", "steer", "follow_up"),
    text: fc.string({ unit: "grapheme", maxLength: 8 }),
  }),
  fc.record({ kind: fc.constant("start" as const) }),
  fc.record({ kind: fc.constant("settle" as const) }),
);

/** 按调用顺序记录会话发出的命令，由用例决定清空队列返回什么。 */
function createQueuePort(cleared: () => AgentQueue) {
  const calls: string[] = [];
  let emit: (event: AgentEvent) => void = () => {};
  const connection: AgentConnection = {
    getState: async () => queueState,
    getEntries: async () => ({ entries: [], leafId: null }),
    switchSession: async () => ({ cancelled: false }),
    setSessionName: async () => {},
    listCommands: async () => [],
    submitPrompt: async () => {
      calls.push("prompt");
      return "started";
    },
    steer: async () => {
      calls.push("steer");
      return "queued";
    },
    followUp: async () => {
      calls.push("follow_up");
      return "queued";
    },
    clearQueue: async () => {
      calls.push("clear_queue");
      return cleared();
    },
    stop: async () => {
      calls.push("abort");
    },
    newSession: async () => ({ cancelled: false }),
    listModels: async () => [],
    setModel: async (model) => model,
    listThinkingLevels: async () => ["off"],
    setThinkingLevel: async () => {},
    answerDialog: () => {},
    dispose: async () => {},
  };
  const port: AgentPort = {
    open(onEvent) {
      emit = onEvent;
      return connection;
    },
  };
  return { port, calls, emit: (event: AgentEvent) => emit(event) };
}

function createSession(port: AgentPort) {
  const messages: SessionUpdate[] = [];
  const session = new ChatSession({
    workspace: { name: "fixture", path: "/fixture" },
    initialTarget: { kind: "continue" },
    openPort: () => port,
    remember: () => {},
  });
  session.subscribe((update) => messages.push(structuredClone(update)));
  return { session, messages };
}

test("QUEUE-P01 普通提问只在空闲提交，插话与追加只在运行中提交", async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(stepsArbitrary, { maxLength: 12 }), async (steps) => {
      const port = createQueuePort(() => ({ steering: [], followUp: [] }));
      const { session } = createSession(port.port);
      await session.connect();
      for (const step of steps) {
        if (step.kind === "start") {
          port.emit({ type: "agent_start" });
          continue;
        }
        if (step.kind === "settle") {
          port.emit({ type: "agent_settled", aborted: false });
          continue;
        }
        const phase = session.getSnapshot().status.phase;
        const before = port.calls.length;
        const accepted = await session.submitPrompt(step.text, undefined, step.mode);
        const allowed = step.mode === "prompt" ? phase === "idle" : phase === "running";
        // 空文本在哪个阶段都不发命令。
        if (allowed && step.text.trim()) {
          expect(accepted, `阶段 ${phase} 应接受 ${step.mode}`).toBe(true);
          expect(port.calls.at(-1)).toBe(step.mode === "follow_up" ? "follow_up" : step.mode);
        } else {
          expect(accepted, `阶段 ${phase} 不应接受 ${step.mode}`).toBe(false);
          expect(port.calls.length, `阶段 ${phase} 拒绝 ${step.mode} 时不应发命令`).toBe(before);
        }
      }
    }),
    { numRuns: 100 },
  );
});

test("QUEUE-P02 队列事件进入状态，停止全部先清空再中止并把文字还给草稿", async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.array(fc.string({ unit: "grapheme", minLength: 1, maxLength: 8 }), { maxLength: 3 }),
      fc.array(fc.string({ unit: "grapheme", minLength: 1, maxLength: 8 }), { maxLength: 3 }),
      async (steering, followUp) => {
        const port = createQueuePort(() => ({ steering, followUp }));
        const { session, messages } = createSession(port.port);
        await session.connect();
        port.emit({ type: "agent_start" });
        port.emit({ type: "queue_update", queue: { steering, followUp } });
        // 空队列按契约省略字段，页面据此隐藏队列区。
        const expectedQueue =
          steering.length || followUp.length ? { steering, followUp } : undefined;
        expect(session.getSnapshot().status.queue).toEqual(expectedQueue);

        await session.stop();
        const cleared = port.calls.indexOf("clear_queue");
        const aborted = port.calls.indexOf("abort");
        expect(cleared).toBeGreaterThanOrEqual(0);
        expect(cleared).toBeLessThan(aborted);

        const appended = messages.flatMap((update) =>
          update.type === "draft_append" ? [update.text] : [],
        );
        const expected = [...steering, ...followUp].join("\n\n");
        expect(appended).toEqual(expected ? [expected] : []);
        port.emit({ type: "agent_settled", aborted: true });
        expect(session.getSnapshot().status.queue).toBeUndefined();
      },
    ),
    { numRuns: 60 },
  );
});
