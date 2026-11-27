// 队列集成用例：核对停止顺序、草稿回填、断开后的队列和桥接的模式传递。
import { setImmediate as flushIo } from "node:timers/promises";
import { expect, test } from "vitest";
import type { HostToWebview } from "../../src/contracts/sidebar";
import { createChatBridge } from "../../src/host/vscode/chatBridge";
import { ChatSession, type SessionUpdate } from "../../src/session/chatSession";
import type {
  AgentConnection,
  AgentEvent,
  AgentPort,
  AgentQueue,
  AgentState,
} from "../../src/session/agentPort";

const state: AgentState = {
  model: { provider: "fixture", id: "local" },
  thinkingLevel: "off",
  sessionId: "queue-session",
  sessionFile: "/fixture/queue.jsonl",
};

/** 每次重连新开一条可控连接，并记录会话发出的命令。 */
function createHarness() {
  const calls: string[] = [];
  const emitters: Array<(event: AgentEvent) => void> = [];
  let cleared: AgentQueue = { steering: [], followUp: [] };

  const connection = (): AgentConnection => ({
    getState: async () => state,
    getEntries: async () => ({ entries: [], leafId: null }),
    switchSession: async () => ({ cancelled: false }),
    setSessionName: async () => {},
    listCommands: async () => [],
    submitPrompt: async (text) => {
      calls.push(`prompt:${text}`);
      return "started";
    },
    steer: async (text) => {
      calls.push(`steer:${text}`);
      return "queued";
    },
    followUp: async (text) => {
      calls.push(`follow_up:${text}`);
      return "queued";
    },
    clearQueue: async () => {
      calls.push("clear_queue");
      return cleared;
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
  });
  const port: AgentPort = {
    open(onEvent) {
      emitters.push(onEvent);
      return connection();
    },
  };
  const messages: SessionUpdate[] = [];
  const session = new ChatSession({
    workspace: { name: "fixture", path: "/fixture" },
    initialTarget: { kind: "continue" },
    openPort: () => port,
    remember: () => {},
  });
  session.subscribe((update) => messages.push(structuredClone(update)));
  return {
    session,
    messages,
    calls,
    setCleared: (next: AgentQueue) => {
      cleared = next;
    },
    emit: (connectionIndex: number, event: AgentEvent) => emitters[connectionIndex]!(event),
  };
}

test("QUEUE-02 停止全部先清空队列再中止，并把取回的文字追加到草稿", async () => {
  const harness = createHarness();
  await harness.session.connect();
  harness.emit(0, { type: "agent_start" });
  const queue = { steering: ["改成只读"], followUp: ["再补测试"] };
  harness.setCleared(queue);
  harness.emit(0, { type: "queue_update", queue });
  expect(harness.session.getSnapshot().status.queue).toEqual(queue);

  await harness.session.stop();

  expect(harness.calls).toEqual(["clear_queue", "abort"]);
  expect(harness.messages).toContainEqual({ type: "draft_append", text: "改成只读\n\n再补测试" });
  expect(harness.session.getSnapshot().status.queue).toBeUndefined();
});

test("QUEUE-03 旧连接的队列事件不影响当前会话，断开清空队列", async () => {
  const harness = createHarness();
  await harness.session.connect();
  harness.emit(0, { type: "queue_update", queue: { steering: ["旧"], followUp: [] } });
  expect(harness.session.getSnapshot().status.queue).toEqual({ steering: ["旧"], followUp: [] });

  harness.session.dispose();
  expect(harness.session.getSnapshot().status.queue).toBeUndefined();

  await harness.session.connect();
  harness.emit(0, { type: "queue_update", queue: { steering: ["迟到"], followUp: [] } });
  expect(harness.session.getSnapshot().status.queue).toBeUndefined();
  harness.emit(1, { type: "queue_update", queue: { steering: ["新"], followUp: ["后"] } });
  expect(harness.session.getSnapshot().status.queue).toEqual({
    steering: ["新"],
    followUp: ["后"],
  });
});

test("QUEUE-04 桥接把运行中提交方式传给会话", async () => {
  const seen: Array<string | undefined> = [];
  const bridge = createChatBridge({
    snapshot: () => ({
      type: "snapshot",
      entries: [],
      status: {
        phase: "running",
        permissions: { selected: "confirm", applied: "confirm" },
        actions: {
          canPrompt: false,
          canStop: true,
          canEnqueue: true,
          canManageSessions: false,
          canChangeSettings: false,
          canOpenPiTerminal: false,
        },
      },
    }),
    subscribe: () => () => {},
    connect: async () => {},
    submitPrompt: async (_text, mode) => {
      seen.push(mode);
      return true;
    },
    readSettings: async () => {
      throw new Error("本次用例不读设置。");
    },
    setModel: async () => {
      throw new Error("本次用例不改模型。");
    },
    setThinkingLevel: async () => {
      throw new Error("本次用例不改档位。");
    },
    pickCommand: async () => undefined,
  });
  const received: HostToWebview[] = [];
  const binding = bridge.bind((message) => received.push(message));
  binding.receive({ type: "ready" });
  binding.receive({
    type: "prompt",
    requestId: "r1",
    text: "插一句",
    referenceIds: [],
    mode: "steer",
  });
  binding.receive({
    type: "prompt",
    requestId: "r2",
    text: "追加",
    referenceIds: [],
    mode: "follow_up",
  });
  binding.receive({ type: "prompt", requestId: "r3", text: "普通", referenceIds: [] });
  await flushIo();

  expect(seen).toEqual(["steer", "follow_up", undefined]);
  expect(
    received
      .filter((message) => message.type === "prompt_result")
      .map((message) => message.requestId),
  ).toEqual(["r1", "r2", "r3"]);
});
