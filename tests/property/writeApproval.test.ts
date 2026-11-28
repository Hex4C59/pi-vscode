// 审批属性测试：生成不同的预览和结束方式，核对页面只能操作有效请求。
import fc from "fast-check";
import { expect, test } from "vitest";
import type { HostToWebview, WebviewToHost } from "../../src/contracts/sidebar";
import { createChatHost } from "../../src/host/vscode/chatBridge";
import type { AgentEvent } from "../../src/session/agentPort";
import { ChatSession } from "../../src/session/chatSession";
import { createSettingsFixture } from "../fixtures/settingsSession";

const text = fc.string({ unit: "grapheme", maxLength: 24 });
const previews = fc.record({
  tool: fc.constantFrom("edit" as const, "write" as const),
  before: text,
  after: text,
  refreshed: fc.boolean(),
  end: fc.constantFrom("allow", "deny", "tool_end", "stop", "disconnect"),
  staleClicks: fc.integer({ min: 1, max: 4 }),
  key: fc.uuid(),
});

function visibleDialog(messages: HostToWebview[]) {
  return messages.findLast((message) => message.type === "snapshot" || message.type === "status")
    ?.status.dialog;
}

test("APPROVAL-P01 预览与应答只作用于当前有效请求", async () => {
  const seed = process.env.FC_SEED;
  const path = process.env.FC_PATH;
  await fc.assert(
    fc.asyncProperty(
      previews,
      async ({ tool, before, after, end, key, refreshed, staleClicks }) => {
        const fixture = createSettingsFixture();
        const answers: [string, string | boolean | null][] = [];
        const session = new ChatSession({
          initialTarget: { kind: "continue" },
          workspace: { name: "workspace", path: "/workspace" },
          openPort: () => ({
            open: (emit) => ({
              ...fixture.port.open(emit),
              answerDialog: (id, value) => answers.push([id, value]),
            }),
          }),
          remember: () => {},
        });
        const opened: unknown[] = [];
        const deps = {
          session,
          attachments: undefined,
          pickImage: async () => undefined,
          showQuickPick: async () => undefined,
          showInputBox: async () => undefined,
          showInformationMessage: () => {},
          pickDiagnostic: async () => undefined,
          readSelection: () => undefined,
          openSelection: async () => {},
          openPiTerminal: () => {},
          openFile: async () => {},
          openWritePreview: async (id: string, preview: unknown) => {
            opened.push({ id, preview });
          },
        };
        const host = createChatHost(deps);
        const first: HostToWebview[] = [];
        const reopened: HostToWebview[] = [];
        const origin = host.bind((message) => first.push(message));
        const current = host.bind((message) => reopened.push(message));
        try {
          const connecting = session.connect();
          const connection = fixture.connections[0];
          connection.resolveState();
          await Promise.resolve();
          connection.resolveEntries();
          await connecting;
          origin.receive({ type: "ready" });
          const id = `approval-${key}`;
          const callId = `call-${key}`;
          const preview = {
            callId,
            tool,
            path: `/workspace/${key}.txt`,
            before,
            after,
            refreshed,
          };
          connection.emit({ type: "agent_start" });
          connection.emit({
            type: "extension_ui_request",
            request: { method: "write_approval", id, preview },
          } as unknown as AgentEvent);
          const expected = {
            method: "write_approval",
            id,
            tool,
            path: preview.path,
            refreshed,
          };
          expect(visibleDialog(first), "有效请求应先出现在侧栏").toMatchObject(expected);
          expect(visibleDialog(first)).not.toHaveProperty("preview");
          origin.dispose();
          current.receive({ type: "ready" });
          expect(visibleDialog(reopened), "重开后仍可审阅同一请求").toMatchObject(expected);

          const open = (requestId: string) =>
            ({ type: "open_write_preview", id: requestId }) as unknown as WebviewToHost;
          const answer = (requestId: string, value: boolean) =>
            ({ type: "dialog", id: requestId, value }) as const;
          origin.receive(open(id));
          origin.receive(answer(id, true));
          current.receive(open(`${id}-unknown`));
          current.receive(answer(`${id}-unknown`, true));
          expect(opened).toEqual([]);
          expect(answers).toEqual([]);
          current.receive(open(id));
          expect(opened).toEqual([{ id, preview }]);

          if (end === "allow" || end === "deny") current.receive(answer(id, end === "allow"));
          else if (end === "disconnect") connection.emit({ type: "process_exit", message: "退出" });
          else if (end === "stop") await session.stop();
          else connection.emit({ type: "tool_end", callId, output: "取消", isError: true });

          expect(visibleDialog(reopened)).toBeUndefined();
          for (let i = 0; i < staleClicks; i++) {
            current.receive(open(id));
            current.receive(answer(id, true));
          }
          expect(opened).toHaveLength(1);
          expect(answers).toEqual(
            end === "allow" || end === "deny"
              ? [[id, end === "allow"]]
              : end === "stop"
                ? [[id, null]]
                : [],
          );
        } finally {
          origin.dispose();
          current.dispose();
          session.dispose();
        }
      },
    ),
    { numRuns: 300, ...(seed ? { seed: Number(seed) } : {}), ...(path ? { path } : {}) },
  );
});
