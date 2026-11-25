// 桥接接线测试：用真实会话验证快照握手、提问回执和设置请求。
import { setImmediate as flushIo } from "node:timers/promises";
import { expect, test } from "vitest";
import type { HostToWebview } from "../../src/contracts/sidebar";
import { createChatBridge } from "../../src/host/vscode/chatBridge";
import { ChatSession } from "../../src/session/chatSession";
import { createSettingsFixture } from "../fixtures/settingsSession";

test("BRIDGE-01 真实会话下先发快照再增量，提问回执只送发起页面", async () => {
  const fixture = createSettingsFixture();
  const session = new ChatSession({
    workspace: { name: "fixture", path: "/workspace" },
    initialTarget: { kind: "file", path: "/sessions/a.jsonl" },
    openPort: () => fixture.port,
    remember: () => {},
  });
  const bridge = createChatBridge({
    snapshot: () => ({ type: "snapshot", ...session.getSnapshot() }),
    subscribe: (listener) => session.subscribe((update) => listener(update as HostToWebview)),
    connect: () => session.connect(),
    submitPrompt: (text) => session.submitPrompt(text),
    readSettings: () => session.readSettings(),
    setModel: (model) => session.setModel(model),
    setThinkingLevel: (level) => session.setThinkingLevel(level),
    pickCommand: async () => undefined,
  });
  const first: HostToWebview[] = [];
  const second: HostToWebview[] = [];

  try {
    const a = bridge.bind((message) => first.push(message));
    const b = bridge.bind((message) => second.push(message));
    a.receive({ type: "ready" });
    b.receive({ type: "ready" });
    a.receive({ type: "ready" });
    await flushIo();
    fixture.connections[0]!.resolveState();
    await flushIo();
    fixture.connections[0]!.resolveEntries();
    await flushIo();

    expect(a.receive).toBeTypeOf("function");
    expect(first[0]?.type).toBe("snapshot");
    expect(second[0]?.type).toBe("snapshot");
    // 首条是 ready 时的快照，握手完成的快照可以再发一次，但不会重复订阅。

    a.receive({ type: "prompt", requestId: "prompt-a", text: "第一条", referenceIds: [] });
    await flushIo();
    fixture.connections[0]!.resolvePrompt(true);
    await flushIo();
    // handled 命令结算后会重新读状态，回执在刷新完成后才发。
    fixture.connections[0]!.resolveState();
    await flushIo();
    expect(first).toContainEqual({ type: "prompt_result", requestId: "prompt-a", accepted: true });
    expect(second).not.toContainEqual(
      expect.objectContaining({ type: "prompt_result", requestId: "prompt-a" }),
    );

    a.receive({ type: "read_settings", requestId: "settings-a" });
    await flushIo();
    fixture.connections[0]!.resolveState();
    await flushIo();
    expect(first).toContainEqual(
      expect.objectContaining({
        type: "settings_result",
        requestId: "settings-a",
        sessionId: "session-a",
        ok: true,
      }),
    );

    a.dispose();
    a.receive({ type: "prompt", requestId: "prompt-late", text: "销毁后", referenceIds: [] });
    await flushIo();
    expect(first.filter((message) => message.type === "prompt_result")).toHaveLength(1);
    expect(second).not.toContainEqual(
      expect.objectContaining({ type: "prompt_result", requestId: "prompt-late" }),
    );
  } finally {
    session.dispose();
  }
});
