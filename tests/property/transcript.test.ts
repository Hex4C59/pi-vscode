// 属性测试：活跃分支、工具配对和快照副本不随输入形状变化。
import fc from "fast-check";
import { expect, test } from "vitest";
import type { AgentHistory, AgentHistoryEntry } from "../../src/session/agentPort";
import { Transcript } from "../../src/session/transcript";

const pathNodes = fc.array(
  fc.oneof(
    fc.record({ kind: fc.constant("user" as const), text: fc.string({ maxLength: 20 }) }),
    fc.record({ kind: fc.constant("other" as const) }),
  ),
  { minLength: 1, maxLength: 12 },
);
const abandoned = fc.array(fc.record({ parent: fc.nat(), text: fc.string({ maxLength: 20 }) }), {
  maxLength: 5,
});

test("TRANSCRIPT-P01 只输出从 leafId 到根的活跃分支", () => {
  const seed = process.env.FC_SEED;
  const path = process.env.FC_PATH;
  fc.assert(
    fc.property(pathNodes, abandoned, (nodes, branches) => {
      const entries: AgentHistoryEntry[] = [];
      const texts: string[] = [];
      let parentId: string | null = null;
      nodes.forEach((node, index) => {
        const id = `p${index}`;
        if (node.kind === "user") {
          entries.push({
            type: "message",
            id,
            parentId,
            message: { role: "user", text: node.text },
          });
          texts.push(node.text);
        } else entries.push({ type: "other", id, parentId });
        parentId = id;
      });
      const leafId = parentId;
      branches.forEach((branch, index) => {
        const parent = `p${branch.parent % nodes.length}`;
        entries.push({
          type: "message",
          id: `b${index}`,
          parentId: parent,
          message: { role: "user", text: branch.text },
        });
      });

      const transcript = new Transcript();
      transcript.replace({ entries, leafId });
      const snapshot = transcript.snapshot();
      expect(snapshot.flatMap((entry) => (entry.kind === "user" ? [entry.text] : []))).toEqual(
        texts,
      );
      if (snapshot[0] && snapshot[0].kind !== "tool") snapshot[0].text = "改坏副本";
      const again = transcript.snapshot();
      if (again[0] && again[0].kind !== "tool") expect(again[0].text).not.toBe("改坏副本");
    }),
    {
      numRuns: 300,
      seed: seed === undefined ? undefined : Number(seed),
      path,
      endOnFailure: path !== undefined,
    },
  );
});

const callPlans = fc.array(
  fc.record({
    output: fc.string({ maxLength: 60 }),
    isError: fc.boolean(),
    keep: fc.boolean(),
  }),
  { minLength: 1, maxLength: 5 },
);

test("TRANSCRIPT-P02 工具结果按调用 ID 配对，缺失结果标为错误", () => {
  const seed = process.env.FC_SEED;
  const path = process.env.FC_PATH;
  fc.assert(
    fc.property(callPlans, (calls) => {
      const tools = calls.map((_, index) => ({
        id: `call-${index}`,
        name: `tool-${index}`,
        input: "{}",
      }));
      const entries: AgentHistoryEntry[] = [
        {
          type: "message",
          id: "assistant",
          parentId: null,
          message: { role: "assistant", text: "准备调用", tools },
        },
      ];
      let parentId = "assistant";
      calls.forEach((call, index) => {
        if (!call.keep) return;
        const id = `result-${index}`;
        entries.push({
          type: "message",
          id,
          parentId,
          message: {
            role: "tool_result",
            callId: `call-${index}`,
            name: `tool-${index}`,
            output: call.output,
            isError: call.isError,
          },
        });
        parentId = id;
      });

      const transcript = new Transcript();
      transcript.replace({ entries: entries as AgentHistory["entries"], leafId: parentId });
      const toolsOut = transcript
        .snapshot()
        .flatMap((entry) => (entry.kind === "tool" ? [entry] : []));
      expect(toolsOut).toHaveLength(calls.length);
      calls.forEach((call, index) => {
        expect(toolsOut[index]).toMatchObject({
          name: `tool-${index}`,
          status: call.keep ? (call.isError ? "error" : "done") : "error",
          output: call.keep ? call.output : "",
        });
      });
    }),
    {
      numRuns: 300,
      seed: seed === undefined ? undefined : Number(seed),
      path,
      endOnFailure: path !== undefined,
    },
  );
});
