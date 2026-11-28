// 工具审批属性测试：重开、停止和工具结算后，过期回答不能再执行。
import fc from "fast-check";
import { expect, test } from "vitest";
import type { AgentEvent } from "../../src/session/agentPort";
import { permissionSession } from "../fixtures/permissionSession";

test("PERMISSION-P03 工具确认只回答一次，结算和停止清理有效请求", async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.uuid(),
      fc.string({ maxLength: 32 }),
      fc.constantFrom("allow", "deny", "stop", "tool_end", "settled", "disconnect"),
      async (id, input, end) => {
        const f = permissionSession();
        try {
          await f.session.connect();
          const current = f.launches[0];
          current.emit({ type: "agent_start" });
          current.emit({
            type: "extension_ui_request",
            request: { id, method: "tool_approval", approval: { callId: id, tool: "bash", input } },
          } as unknown as AgentEvent);
          expect(f.session.getSnapshot().status.dialog).toMatchObject({
            id,
            method: "tool_approval",
            tool: "bash",
            input,
          });
          expect(f.session.getSnapshot().status.dialog).not.toHaveProperty("approval");
          if (end === "allow" || end === "deny") f.session.answerDialog(id, end === "allow");
          else if (end === "stop") await f.session.stop();
          else if (end === "tool_end")
            current.emit({ type: "tool_end", callId: id, output: "取消", isError: true });
          else if (end === "settled") current.emit({ type: "agent_settled", aborted: true });
          else current.emit({ type: "process_exit", message: "退出" });
          expect(f.session.getSnapshot().status.dialog).toBeUndefined();
          f.session.answerDialog(id, true);
          f.session.answerDialog(`${id}-unknown`, true);
          expect(f.answers).toEqual(
            end === "allow" || end === "deny"
              ? [[id, end === "allow"]]
              : end === "stop"
                ? [[id, null]]
                : [],
          );
        } finally {
          await f.close();
        }
      },
    ),
    {
      numRuns: 300,
      ...(process.env.FC_SEED ? { seed: Number(process.env.FC_SEED) } : {}),
      ...(process.env.FC_PATH ? { path: process.env.FC_PATH } : {}),
    },
  );
});
