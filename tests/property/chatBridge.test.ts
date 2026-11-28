// 桥接属性测试：用可控绑定生成重复 ready、页面重建和乱序异步回执。
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { setImmediate as flushIo } from "node:timers/promises";
import fc from "fast-check";
import { expect, test, vi } from "vitest";
import type {
  HostToWebview,
  SidebarModel,
  SidebarSettingsCandidates,
  SidebarSnapshot,
  WebviewToHost,
} from "../../src/contracts/sidebar";

const bridgePath = "../../src/host/vscode/chatBridge";
const bridgeFile = resolve("src/host/vscode/chatBridge.ts");

type SessionUpdate =
  SidebarSnapshot | Extract<HostToWebview, { type: "status" | "entry" | "draft" }>;

interface ChatBridgeBinding {
  receive(message: WebviewToHost): void;
  dispose(): void;
}

interface ChatBridgeDependencies {
  snapshot(): SidebarSnapshot;
  subscribe(listener: (update: SessionUpdate) => void): () => void;
  connect(): Promise<void>;
  submitPrompt(text: string): Promise<boolean>;
  readSettings(): Promise<SidebarSettingsCandidates>;
  setModel(model: SidebarModel): Promise<SidebarSettingsCandidates>;
  setThinkingLevel(level: string): Promise<SidebarSettingsCandidates>;
  pickCommand(): Promise<string | undefined>;
}

interface ChatBridgeModule {
  createChatBridge(dependencies: ChatBridgeDependencies): {
    bind(post: (message: HostToWebview) => void): ChatBridgeBinding;
  };
}

/** 先检查公开入口，缺少桥接实现时应明确失败而不是加载时报错。 */
async function bridgeModule() {
  expect(existsSync(bridgeFile), "应提供独立的页面桥接模块").toBe(true);
  return vi.importActual<ChatBridgeModule>(bridgePath);
}

const model: SidebarModel = { provider: "fixture", id: "local" };

function snapshot(sessionId = "session-a"): SidebarSnapshot {
  return {
    type: "snapshot",
    entries: [],
    status: {
      phase: "idle",
      permissions: { selected: "confirm", applied: "confirm" },
      session: { id: sessionId },
      model,
      thinkingLevel: "low",
      actions: {
        canPrompt: true,
        canStop: false,
        canEnqueue: false,
        canManageSessions: true,
        canChangeSettings: true,
        canOpenPiTerminal: false,
      },
    },
  };
}

function candidates(sessionId = "session-a"): SidebarSettingsCandidates {
  return { sessionId, model, models: [model], thinkingLevels: ["off", "low"] };
}

type Completion = boolean | SidebarSettingsCandidates | string | undefined;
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

type Operation = {
  kind: "prompt" | "settings" | "command";
  requestId: string;
  origin: string;
  pending: Deferred<Completion>;
};

const plans = fc.record({
  duplicateReady: fc.boolean(),
  disposeFirst: fc.boolean(),
  replaceFirst: fc.boolean(),
  successes: fc.array(fc.boolean(), { minLength: 6, maxLength: 6 }),
  order: fc.uniqueArray(fc.integer({ min: 0, max: 5 }), { minLength: 6, maxLength: 6 }),
  texts: fc.array(fc.string({ unit: "grapheme", maxLength: 16 }), {
    minLength: 2,
    maxLength: 5,
  }),
});

test("BRIDGE-P01 快照先于订阅，私有回执只交付仍有效的发起绑定", async () => {
  const seed = process.env.FC_SEED;
  const path = process.env.FC_PATH;
  const { createChatBridge } = await bridgeModule();
  await fc.assert(
    fc.asyncProperty(plans, async (plan) => {
      const trace: string[] = [];
      const listeners = new Set<(update: SessionUpdate) => void>();
      const operations: Operation[] = [];
      let subscriptions = 0;
      let connects = 0;
      const deps: ChatBridgeDependencies = {
        snapshot() {
          trace.push("snapshot");
          return snapshot();
        },
        subscribe(listener) {
          trace.push("subscribe");
          subscriptions++;
          listeners.add(listener);
          return () => {
            trace.push("unsubscribe");
            listeners.delete(listener);
          };
        },
        connect() {
          trace.push("connect");
          connects++;
          return Promise.resolve();
        },
        submitPrompt(text: string): Promise<boolean> {
          const pending = deferred<Completion>();
          operations.push({
            kind: "prompt",
            requestId: `prompt-${operations.length}`,
            origin: "A",
            pending,
          });
          void text;
          return pending.promise.then((value) => value === true);
        },
        readSettings(): Promise<SidebarSettingsCandidates> {
          const pending = deferred<Completion>();
          operations.push({
            kind: "settings",
            requestId: `settings-${operations.length}`,
            origin: "A",
            pending,
          });
          return pending.promise.then((value) => {
            if (!value || typeof value !== "object") throw new Error("设置没有返回候选");
            return value;
          });
        },
        setModel(model: SidebarModel): Promise<SidebarSettingsCandidates> {
          const pending = deferred<Completion>();
          operations.push({
            kind: "settings",
            requestId: `settings-${operations.length}`,
            origin: "A",
            pending,
          });
          void model;
          return pending.promise.then((value) => {
            if (!value || typeof value !== "object") throw new Error("设置没有返回候选");
            return value;
          });
        },
        setThinkingLevel(level: string): Promise<SidebarSettingsCandidates> {
          const pending = deferred<Completion>();
          operations.push({
            kind: "settings",
            requestId: `settings-${operations.length}`,
            origin: "A",
            pending,
          });
          void level;
          return pending.promise.then((value) => {
            if (!value || typeof value !== "object") throw new Error("设置没有返回候选");
            return value;
          });
        },
        pickCommand(): Promise<string | undefined> {
          const pending = deferred<Completion>();
          operations.push({
            kind: "command",
            requestId: `command-${operations.length}`,
            origin: "A",
            pending,
          });
          return pending.promise.then((value) => (typeof value === "string" ? value : undefined));
        },
      };
      const bridge = createChatBridge(deps);
      const bindings = new Map<
        string,
        { api: ChatBridgeBinding; messages: HostToWebview[]; alive: boolean; ready: boolean }
      >();

      const bind = (id: string) => {
        const record = {
          api: undefined as unknown as ChatBridgeBinding,
          messages: [] as HostToWebview[],
          alive: true,
          ready: false,
        };
        record.api = bridge.bind((message) => {
          trace.push(`post:${id}:${message.type}`);
          record.messages.push(structuredClone(message));
        });
        record.api.receive({ type: "ready" });
        if (id === "A" && plan.duplicateReady) record.api.receive({ type: "ready" });
        record.ready = true;
        bindings.set(id, record);
        return record;
      };
      const emit = (update: SessionUpdate) => {
        for (const listener of [...listeners]) listener(update);
      };
      const request = (id: string, message: WebviewToHost) => {
        const binding = bindings.get(id)!;
        binding.api.receive(message);
        const operation = operations.at(-1)!;
        operation.origin = id;
        if (message.type === "prompt") operation.requestId = message.requestId;
        else if (message.type === "set_model" || message.type === "set_thinking_level")
          operation.requestId = message.requestId;
        else if (message.type === "read_settings") operation.requestId = message.requestId;
        return operation;
      };

      const a = bind("A");
      const b = bind("B");
      expect(a.messages[0]?.type).toBe("snapshot");
      expect(b.messages[0]?.type).toBe("snapshot");
      expect(trace.slice(0, 4)).toEqual(["snapshot", "post:A:snapshot", "subscribe", "connect"]);
      // 重复 ready 只补快照，不重复订阅；订阅次数由下面的断言负责。
      expect(subscriptions).toBe(2);
      expect(connects).toBe(2);

      request("A", { type: "prompt", requestId: "prompt-a", text: "A 的提问", referenceIds: [] });
      request("B", { type: "prompt", requestId: "prompt-b", text: "B 的提问", referenceIds: [] });
      request("A", { type: "read_settings", requestId: "settings-a" });
      request("B", { type: "set_model", requestId: "settings-b", model });
      request("A", { type: "pick_command" });
      request("B", { type: "set_thinking_level", requestId: "settings-b-level", level: "low" });
      expect(operations.map(({ kind }) => kind)).toEqual([
        "prompt",
        "prompt",
        "settings",
        "settings",
        "command",
        "settings",
      ]);

      emit({ type: "entry", entry: { id: 1, kind: "notice", text: plan.texts[0]! } });
      expect(a.messages.filter((message) => message.type === "entry")).toHaveLength(1);
      expect(b.messages.filter((message) => message.type === "entry")).toHaveLength(1);

      if (plan.disposeFirst) {
        const beforeDispose = a.messages.length;
        a.api.dispose();
        a.alive = false;
        if (plan.replaceFirst) {
          const c = bind("C");
          expect(c.messages[0]?.type).toBe("snapshot");
        }
        emit({ type: "entry", entry: { id: 2, kind: "notice", text: plan.texts[1]! } });
        expect(a.messages).toHaveLength(beforeDispose);
        expect(b.messages.filter((message) => message.type === "entry")).toHaveLength(2);
        if (plan.replaceFirst)
          expect(
            bindings.get("C")!.messages.filter((message) => message.type === "entry"),
          ).toHaveLength(1);
      }

      for (const [position, index] of plan.order.entries()) {
        const operation = operations[index]!;
        const success = plan.successes[index]!;
        if (operation.kind === "prompt") {
          if (success) operation.pending.resolve(success);
          else operation.pending.reject(new Error(`拒绝 ${position}`));
        } else if (operation.kind === "settings") {
          if (success) operation.pending.resolve(candidates());
          else operation.pending.reject(new Error(`设置失败 ${position}`));
        } else if (success) operation.pending.resolve("fixture-command");
        else operation.pending.resolve(undefined);
        await flushIo();
      }

      expect(subscriptions).toBe(plan.disposeFirst && plan.replaceFirst ? 3 : 2);
      expect(connects).toBe(plan.disposeFirst && plan.replaceFirst ? 3 : 2);
      expect(listeners.size).toBe(plan.disposeFirst ? (plan.replaceFirst ? 2 : 1) : 2);
      for (const [id, binding] of bindings) {
        expect(binding.messages[0]?.type, `${id} 首次消息必须是快照`).toBe("snapshot");
        expect(binding.ready).toBe(true);
        // 首个 ready 发快照；重复 ready 只补快照，不再订阅。
        expect(
          binding.messages.filter((message) => message.type === "snapshot").length,
        ).toBeGreaterThanOrEqual(1);
        if (!binding.alive) {
          const originals = binding.messages.filter(
            (message) =>
              message.type === "prompt_result" ||
              message.type === "settings_result" ||
              message.type === "draft",
          );
          expect(originals, "销毁后不再接收私有回执").toEqual([]);
        }
      }
      const privateMessages = (id: string) =>
        bindings
          .get(id)!
          .messages.filter(
            (message) =>
              message.type === "prompt_result" ||
              message.type === "settings_result" ||
              message.type === "draft",
          );
      for (const [id, binding] of bindings) {
        if (!binding.alive) {
          expect(privateMessages(id), "销毁后不再接收私有回执").toEqual([]);
          continue;
        }
        const own = operations.filter(({ origin }) => origin === id);
        // 回执按完成顺序到达；按请求 ID 核对归属，不假设到达顺序。
        const expectedKeys = own.flatMap((operation) => {
          if (operation.kind === "prompt") return [`prompt_result:${operation.requestId}`];
          if (operation.kind === "settings") return [`settings_result:${operation.requestId}`];
          // 选中的命令由会话写进草稿并广播，桥接不额外回填。
          return [];
        });
        const actualKeys = privateMessages(id).map((message) =>
          message.type === "draft" ? "draft" : `${message.type}:${message.requestId}`,
        );
        expect(actualKeys.sort(), `${id} 只收到自己的回执`).toEqual(expectedKeys.sort());
        for (const operation of own) {
          const success = plan.successes[operations.indexOf(operation)]!;
          if (operation.kind === "prompt")
            expect(privateMessages(id)).toContainEqual({
              type: "prompt_result",
              requestId: operation.requestId,
              accepted: success,
            });
          else if (operation.kind === "settings")
            expect(privateMessages(id)).toContainEqual(
              success
                ? {
                    type: "settings_result",
                    requestId: operation.requestId,
                    sessionId: "session-a",
                    ok: true,
                    candidates: candidates(),
                  }
                : {
                    type: "settings_result",
                    requestId: operation.requestId,
                    sessionId: "session-a",
                    ok: false,
                    error: expect.stringContaining("失败"),
                  },
            );
        }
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
