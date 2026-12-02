// 空会话复用：让真实 RPC 适配器读到不同的历史分支，并在回执前插入会话事件。
import { spawn } from "node:child_process";
import fc from "fast-check";
import { expect, test, vi } from "vitest";
import { createPiAgent } from "../../src/host/pi/piAgent";
import { ChatSession } from "../../src/session/chatSession";
import { createRpcProcess } from "../fixtures/rpcProcess";

vi.mock("node:child_process", { spy: true });

const initial = fc.constantFrom(
  [],
  ["model_change"],
  ["thinking_level_change"],
  ["model_change", "thinking_level_change"],
);
const hidden = fc.array(
  fc.constantFrom("custom", "label", "model_change", "thinking_level_change"),
  { maxLength: 6 },
);

test("NEW-EMPTY-P02 初始设置允许复用，分支记录和核对期间的进程状态决定能否继续", async () => {
  await fc.assert(
    fc.asyncProperty(
      initial,
      hidden,
      fc.constantFrom("就绪", "开始回复", "断开"),
      async (settings, branches, duringRead) => {
        const rpc = createRpcProcess();
        vi.mocked(spawn).mockReturnValueOnce(rpc.child);
        let checking = false;
        let requested = 0;
        const entries = settings.map((type, i) => ({
          type,
          id: String(i),
          parentId: i ? String(i - 1) : null,
        }));
        const leafId = entries.at(-1)?.id ?? null;
        rpc.child.stdin.on("data", (chunk: Buffer) => {
          const { type, id } = JSON.parse(chunk.toString()) as { type: string; id: string };
          let data: unknown;
          if (type === "get_state") {
            data = {
              sessionId: "ready",
              messageCount: 0,
              pendingMessageCount: 0,
              isStreaming: false,
              isCompacting: false,
            };
          } else if (type === "get_commands") {
            data = { commands: [] };
          } else if (type === "get_entries") {
            if (checking && duringRead === "断开") {
              rpc.close();
              return;
            }
            if (checking && duringRead === "开始回复") rpc.send({ type: "agent_start" });
            data = {
              entries: checking
                ? [
                    ...entries,
                    ...branches.map((type, i) => ({ type, id: `branch-${i}`, parentId: leafId })),
                  ]
                : entries,
              leafId,
            };
          } else if (type === "new_session") {
            requested++;
            data = { cancelled: true };
          } else throw new Error(`意外的 RPC 命令 ${type}`);
          rpc.stdout.write(
            JSON.stringify({ id, type: "response", command: type, success: true, data }) + "\n",
          );
        });
        const session = new ChatSession({
          initialTarget: { kind: "continue" },
          remember: () => {},
          openPort: () => createPiAgent({ nodePath: "fixture", cwd: ".", args: [], env: {} }),
        });
        try {
          await session.connect();
          checking = true;
          await session.newSession(true);
          expect(requested).toBe(duringRead === "就绪" && branches.length > 0 ? 1 : 0);
          expect(session.getSnapshot().status.phase).toBe(
            duringRead === "断开" ? "offline" : duringRead === "开始回复" ? "running" : "idle",
          );
          expect(session.getSnapshot().status.session?.id).toBe("ready");
        } finally {
          session.dispose();
          rpc.close();
        }
      },
    ),
    { numRuns: 300 },
  );
});
