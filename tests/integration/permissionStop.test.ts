// 权限停止回归：取消审批必须晚于 abort，不能先放开整批工具的执行门。
import { expect, test } from "vitest";
import { ChatSession } from "../../src/session/chatSession";
import { createSettingsFixture } from "../fixtures/settingsSession";

test("PERMISSION-06 清空队列期间不先取消工具审批，abort 后才交付取消", async () => {
  const fixture = createSettingsFixture();
  const calls: string[] = [];
  let release = () => {};
  const cleared = new Promise<{ steering: string[]; followUp: string[] }>((resolve) => {
    release = () => resolve({ steering: [], followUp: [] });
  });
  const session = new ChatSession({
    initialTarget: { kind: "continue" },
    remember: () => {},
    openPort: () => ({
      open: (emit) => ({
        ...fixture.port.open(emit),
        clearQueue: () => {
          calls.push("clear_queue");
          return cleared;
        },
        stop: async () => {
          calls.push("abort");
        },
        answerDialog: () => {
          calls.push("cancel");
        },
      }),
    }),
  });
  const connecting = session.connect();
  const connection = fixture.connections[0];
  connection.resolveState();
  await Promise.resolve();
  connection.resolveEntries();
  await connecting;
  connection.emit({ type: "agent_start" });
  connection.emit({
    type: "extension_ui_request",
    request: {
      id: "second",
      method: "tool_approval",
      approval: { callId: "second", tool: "bash", input: "{}" },
    },
  });
  const stopping = session.stop();
  try {
    expect(session.getSnapshot().status.dialog).toBeUndefined();
    expect(calls).not.toContain("cancel");
    await Promise.resolve();
    expect(calls).toEqual(["clear_queue"]);
    session.answerDialog("second", true);
    expect(calls).toEqual(["clear_queue"]);
    release();
    await stopping;
    expect(calls).toEqual(["clear_queue", "abort", "cancel"]);
  } finally {
    release();
    await stopping;
    session.dispose();
    await session.waitForExit();
  }
});
