// 集成测试：持久条目折叠成活跃分支的侧栏记录。
import { expect, test } from "vitest";
import type { AgentHistory, AgentHistoryEntry } from "../../src/session/agentPort";
import { Transcript } from "../../src/session/transcript";

test("TRANSCRIPT-01 只保留活跃分支，按调用 ID 配对工具并截断输出", () => {
  const longOutput = `${"x".repeat(12_100)}end`;
  const entries: AgentHistoryEntry[] = [
    {
      type: "message",
      id: "u1",
      parentId: null,
      message: { role: "user", text: "根问题" },
    },
    {
      type: "message",
      id: "a1",
      parentId: "u1",
      message: {
        role: "assistant",
        text: "根回答",
        tools: [{ id: "call-1", name: "bash", input: '{"command":"echo hi"}' }],
      },
    },
    {
      type: "message",
      id: "abandoned",
      parentId: "a1",
      message: { role: "user", text: "废弃分支" },
    },
    {
      type: "message",
      id: "t1",
      parentId: "a1",
      message: {
        role: "tool_result",
        callId: "call-1",
        name: "bash",
        output: longOutput,
        isError: false,
      },
    },
    { type: "other", id: "o1", parentId: "t1" },
    {
      type: "message",
      id: "u2",
      parentId: "o1",
      message: { role: "user", text: "继续" },
    },
    {
      type: "message",
      id: "a2",
      parentId: "u2",
      message: { role: "assistant", text: "最终回答", tools: [] },
    },
  ];
  const history: AgentHistory = { entries, leafId: "a2" };
  const transcript = new Transcript();
  transcript.replace(history);

  const snapshot = transcript.snapshot();
  expect(snapshot.map((entry) => entry.kind)).toEqual([
    "user",
    "assistant",
    "tool",
    "user",
    "assistant",
  ]);
  expect(snapshot[0]).toMatchObject({ kind: "user", text: "根问题" });
  expect(snapshot[1]).toMatchObject({ kind: "assistant", text: "根回答" });
  expect(snapshot[2]).toMatchObject({
    kind: "tool",
    name: "bash",
    status: "done",
  });
  expect(snapshot[2].kind === "tool" ? snapshot[2].output : "").toContain("…（已截断）");
  expect(snapshot.some((entry) => entry.kind !== "tool" && entry.text.includes("废弃分支"))).toBe(
    false,
  );

  const first = transcript.snapshot();
  if (first[0].kind !== "tool") first[0].text = "被页面改坏";
  expect(transcript.snapshot()[0]).toMatchObject({ text: "根问题" });
});
