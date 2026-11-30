// 属性测试：用逐条生成的消息验证流式合并，以及历史分支和消息字段的对应关系。
import fc from "fast-check";
import { expect, test } from "vitest";
import { openMetadataSession, type SavedEntry } from "../integration/messageMetadataRpc";

const text = fc.string({ unit: "grapheme", maxLength: 8 });
const milliseconds = fc.option(fc.integer({ min: 0, max: 2_000_000_000_000 }), { nil: undefined });
const modelId = fc.option(fc.constantFrom("alias", "provider/v2", "旧模型"), { nil: undefined });
const count = fc.option(fc.nat(1_000_000), { nil: undefined });
const runOptions = {
  numRuns: 300,
  seed: process.env.FC_SEED === undefined ? undefined : Number(process.env.FC_SEED),
  path: process.env.FC_PATH,
};
const id = expect.any(Number);
const reply = fc.record({
  chunks: fc.array(text, { maxLength: 5 }),
  timestamp: milliseconds,
  model: modelId,
  responseModel: modelId,
  totalTokens: count,
  final: text,
});

test("META-P01 任意分块合并到同一记录，结束时只采用本条最终消息的元数据", async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(reply, { minLength: 1, maxLength: 5 }), async (replies) => {
      const live = await openMetadataSession();
      const expected: object[] = [];
      try {
        for (const [
          index,
          { chunks, timestamp, model, responseModel, totalTokens, final },
        ] of replies.entries()) {
          const start = {
            role: "assistant",
            content: [],
            timestamp: index,
            model: "stream-start",
            usage: { totalTokens: 0 },
          };
          live.send({ type: "message_start", message: start });
          let partial = "";
          let replyId: number | undefined;
          for (const chunk of chunks) {
            live.delta(chunk);
            partial += chunk;
            const current = live.entries().at(-1)!;
            replyId ??= current.id;
            expect(live.entries()).toStrictEqual([
              ...expected,
              {
                id: replyId,
                kind: "assistant",
                text: partial,
                timestamp: index,
                model: "stream-start",
              },
            ]);
          }
          const body = `终${final}`;
          live.send({
            type: "message_end",
            message: {
              role: "assistant",
              content: [{ type: "text", text: body }],
              timestamp,
              model,
              responseModel,
              usage: totalTokens === undefined ? undefined : { totalTokens },
            },
          });
          const identity = responseModel ?? model;
          expected.push({
            id: replyId ?? id,
            kind: "assistant",
            text: body,
            ...(timestamp === undefined ? {} : { timestamp }),
            ...(identity === undefined ? {} : { model: identity }),
            ...(totalTokens === undefined ? {} : { totalTokens }),
          });
          expect(live.entries()).toStrictEqual(expected);
        }
      } finally {
        live.close();
      }
    }),
    runOptions,
  );
});

const branchNode = fc.record({
  assistant: fc.boolean(),
  userTime: milliseconds,
  reply,
  abandoned: fc.boolean(),
});

test("META-P02 重载仅返回活跃分支，每条记录的时间、模型和用量来自对应消息", async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(branchNode, { minLength: 1, maxLength: 8 }), async (nodes) => {
      const entries: SavedEntry[] = [];
      const expected: object[] = [];
      let parentId: string | null = null;
      for (const [index, { assistant, userTime, reply, abandoned }] of nodes.entries()) {
        const idOnPath = `p${index}`;
        if (abandoned)
          entries.push({
            type: "message",
            parentId,
            id: `b${index}`,
            message: {
              role: "assistant",
              content: [{ type: "text", text: "相同正文" }],
              timestamp: 42,
              model: "另一分支",
              usage: { totalTokens: 99 },
            },
          });
        const timestamp = assistant ? reply.timestamp : userTime;
        const model = reply.responseModel ?? reply.model;
        const role = assistant ? "assistant" : "user";
        entries.push({
          type: "message",
          parentId,
          id: idOnPath,
          message: {
            role,
            content: [{ type: "text", text: "相同正文" }],
            timestamp,
            ...(assistant
              ? {
                  model: reply.model,
                  responseModel: reply.responseModel,
                  usage: { totalTokens: reply.totalTokens },
                }
              : {}),
          },
        });
        expected.push({
          id,
          kind: role,
          text: "相同正文",
          ...(timestamp === undefined ? {} : { timestamp }),
          ...(assistant && model !== undefined ? { model } : {}),
          ...(assistant && reply.totalTokens !== undefined
            ? { totalTokens: reply.totalTokens }
            : {}),
        });
        parentId = idOnPath;
      }
      const restored = await openMetadataSession(entries, parentId);
      try {
        expect(restored.entries()).toStrictEqual(expected);
      } finally {
        restored.close();
      }
    }),
    runOptions,
  );
});
