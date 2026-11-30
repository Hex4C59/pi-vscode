// 插件显示测试：更新与清除按键生效，旧连接的界面消息不会污染新快照。
import { expect, test } from "vitest";
import fc from "fast-check";
import { ChatSession } from "../../src/session/chatSession";
import { createSettingsFixture } from "../fixtures/settingsSession";

test("插件状态按键替换和清除，重连丢弃旧进程的消息", () => {
  fc.assert(
    fc.property(
      fc.array(
        fc.record({
          key: fc.constantFrom("a", "b"),
          text: fc.option(fc.string({ minLength: 1, maxLength: 40 }), { nil: undefined }),
        }),
        { minLength: 1 },
      ),
      (updates) => {
        const fixture = createSettingsFixture();
        const session = new ChatSession({
          initialTarget: { kind: "continue" },
          openPort: () => fixture.port,
          remember: () => {},
        });
        void session.connect();
        const old = fixture.connections[0]!;
        const expected = new Map<string, string>();
        for (const { key, text } of updates) {
          old.emit({
            type: "extension_ui_request",
            request: { id: "status", method: "setStatus", statusKey: key, statusText: text },
          });
          if (text === undefined) expected.delete(key);
          else expected.set(key, text);
          expect(session.getSnapshot().status.pluginDisplay?.statuses ?? []).toEqual(
            [...expected].map(([key, text]) => ({ key, text })),
          );
        }
        old.emit({
          type: "extension_ui_request",
          request: {
            id: "widget",
            method: "setWidget",
            widgetKey: "w",
            widgetLines: ["<script>literal</script>"],
            widgetPlacement: "belowEditor",
          },
        });
        expect(session.getSnapshot().status.pluginDisplay?.widgets).toEqual([
          { key: "w", lines: ["<script>literal</script>"], placement: "belowEditor" },
        ]);
        old.emit({
          type: "extension_ui_request",
          request: { id: "widget", method: "setWidget", widgetKey: "w" },
        });
        expect(session.getSnapshot().status.pluginDisplay?.widgets ?? []).toEqual([]);
        session.dispose();
        old.emit({
          type: "extension_ui_request",
          request: { id: "late", method: "setStatus", statusKey: "late", statusText: "old" },
        });
        expect(session.getSnapshot().status.pluginDisplay).toBeUndefined();
      },
    ),
    { numRuns: 300 },
  );
});
