// 集成测试：从 Pi 的消息帧和持久条目核对每条侧栏记录的来源。
import { expect, test } from "vitest";
import { openMetadataSession, savedMessages } from "./messageMetadataRpc";

const text = (text: string) => ({ type: "text", text });
const id = expect.any(Number);

test("META-01 同一提问和流式回复按 ID 校正，换模型和重载保留各自的字段", async ({
  onTestFinished,
}) => {
  const live = await openMetadataSession();
  onTestFinished(live.close);
  const user = { role: "user", content: [text("Pi 展开的正文"), { type: "image" }], timestamp: 1 };
  const assistant = {
    role: "assistant",
    content: [text("最终正文")],
    model: "requested-alias",
    responseModel: "provider-version",
    timestamp: 2,
    usage: { totalTokens: 37 },
    stopReason: "stop",
  };
  await live.session.submitPrompt("/template");
  live.send({ type: "agent_start" });
  const userId = live.entries()[0].id;
  live.message(user);
  live.send({
    type: "message_start",
    message: {
      role: "assistant",
      content: [],
      model: "requested-alias",
      timestamp: 2,
      usage: { totalTokens: 0 },
    },
  });
  live.delta("部");
  live.delta("分");
  const partial = live.entries().at(-1)!;
  expect
    .soft(partial)
    .toStrictEqual({ id, kind: "assistant", text: "部分", timestamp: 2, model: "requested-alias" });
  live.send({ type: "message_end", message: assistant });
  live.send({ type: "agent_settled", aborted: false });
  const expected = [
    { id: userId, kind: "user", text: "Pi 展开的正文\n[图片]", timestamp: 1 },
    {
      id: partial.id,
      kind: "assistant",
      text: "最终正文",
      timestamp: 2,
      model: "provider-version",
      totalTokens: 37,
    },
  ];
  expect.soft(live.entries()).toStrictEqual(expected);
  await live.session.setModel({ provider: "fixture", id: "switched" });
  expect.soft(live.entries()).toStrictEqual(expected);

  const next = {
    role: "assistant",
    content: [text("直接结束")],
    model: "per-message-id",
    timestamp: 3,
    usage: { totalTokens: 0 },
  };
  live.message(next);
  const all = [
    ...expected,
    {
      id,
      kind: "assistant",
      text: "直接结束",
      model: "per-message-id",
      timestamp: 3,
      totalTokens: 0,
    },
  ];
  expect.soft(live.entries()).toStrictEqual(all);
  const reloaded = await openMetadataSession(savedMessages([user, assistant, next]));
  onTestFinished(reloaded.close);
  expect(reloaded.entries()).toStrictEqual(all.map((entry) => ({ ...entry, id })));
});

test("META-02 同文追加与插话按实际投递记一次，另一个 Pi 用户消息仍有独立记录", async ({
  onTestFinished,
}) => {
  const live = await openMetadataSession();
  onTestFinished(live.close);
  await live.session.submitPrompt("重复");
  live.send({ type: "agent_start" });
  live.message({ role: "user", content: "重复", timestamp: 10 });
  await live.session.submitPrompt("重复", undefined, "follow_up");
  live.send({ type: "queue_update", steering: [], followUp: ["重复"] });
  await live.session.submitPrompt("重复", undefined, "steer");
  live.send({ type: "queue_update", steering: ["重复"], followUp: ["重复"] });
  const [first, followUp, steer] = live.entries();
  expect(live.entries()).toStrictEqual([
    { id: first.id, kind: "user", text: "重复", timestamp: 10 },
    { id: followUp.id, kind: "user", text: "重复" },
    { id: steer.id, kind: "user", text: "重复" },
  ]);
  expect(live.session.getSnapshot().status.queue).toStrictEqual({
    steering: ["重复"],
    followUp: ["重复"],
  });
  live.send({ type: "queue_update", steering: [], followUp: ["重复"] });
  live.message({ role: "user", content: "插话经 Pi 展开", timestamp: 30 });
  live.send({ type: "queue_update", steering: [], followUp: [] });
  live.message({ role: "user", content: "重复", timestamp: 20 });
  live.message({ role: "user", content: "重复", timestamp: 40 });
  expect(live.entries()).toStrictEqual([
    { id: first.id, kind: "user", text: "重复", timestamp: 10 },
    { id: followUp.id, kind: "user", text: "重复", timestamp: 20 },
    { id: steer.id, kind: "user", text: "插话经 Pi 展开", timestamp: 30 },
    { id, kind: "user", text: "重复", timestamp: 40 },
  ]);
});

test("META-03 无效或缺失的字段单独省略，用户记录只接收时间，零值有效", async ({
  onTestFinished,
}) => {
  const messages = [
    { role: "user", content: "用户", timestamp: 0, model: "无关", usage: { totalTokens: 5 } },
    { role: "assistant", content: [text("旧记录")] },
    {
      role: "assistant",
      content: [text("旧用量")],
      timestamp: "2025-01-01",
      model: " ",
      responseModel: 9,
      usage: { input: 1, output: 2 },
    },
    {
      role: "assistant",
      content: [text("有模型")],
      timestamp: 1e25,
      model: "declared",
      responseModel: "",
      usage: { totalTokens: -1 },
    },
    { role: "assistant", content: [text("有时间")], timestamp: 4, usage: { totalTokens: 0.5 } },
    {
      role: "assistant",
      content: [text("有用量")],
      timestamp: null,
      model: {},
      usage: { totalTokens: 0 },
    },
    { role: "assistant", content: [text("用量未知")], usage: null },
  ];
  const expected = [
    { id, kind: "user", text: "用户", timestamp: 0 },
    { id, kind: "assistant", text: "旧记录" },
    { id, kind: "assistant", text: "旧用量" },
    { id, kind: "assistant", text: "有模型", model: "declared" },
    { id, kind: "assistant", text: "有时间", timestamp: 4 },
    { id, kind: "assistant", text: "有用量", totalTokens: 0 },
    { id, kind: "assistant", text: "用量未知" },
  ];
  const live = await openMetadataSession();
  onTestFinished(live.close);
  messages.forEach(live.message);
  expect.soft(live.entries()).toStrictEqual(expected);
  const reloaded = await openMetadataSession(savedMessages(messages));
  onTestFinished(reloaded.close);
  expect(reloaded.entries()).toStrictEqual(expected);
});

test("META-06 超过 12000 字符的 Markdown 在流式结束与重载后逐字保留", async ({
  onTestFinished,
}) => {
  const markdown = `## 长回复\n\n\`\`\`ts\n${"const answer = '中文🙂';\n".repeat(600)}\`\`\`\n\n**最后一行**\n`;
  const assistant = { role: "assistant", content: [text(markdown)], stopReason: "stop" };
  expect(markdown.length).toBeGreaterThan(12_000);
  const live = await openMetadataSession();
  onTestFinished(live.close);
  live.delta(markdown.slice(0, 12_000));
  live.delta(markdown.slice(12_000));
  live.send({ type: "message_end", message: assistant });
  const restored = await openMetadataSession(savedMessages([assistant]));
  onTestFinished(restored.close);
  for (const [source, entries] of [
    ["实时结束", live.entries()],
    ["重载", restored.entries()],
  ] as const) {
    const entry = entries[0];
    expect.soft(entry.kind === "assistant" && entry.text, source).toBe(markdown);
  }
});

test("META-05 已处理的命令与停止取回的消息保留反馈，下一条同文消息有自己的时间", async ({
  onTestFinished,
}) => {
  const live = await openMetadataSession();
  onTestFinished(live.close);
  await live.session.submitPrompt("/handled");
  const commandId = live.entries()[0].id;
  live.message({ role: "user", content: "/handled", timestamp: 9 });
  live.send({ type: "agent_start" });
  await live.session.submitPrompt("取回", undefined, "follow_up");
  live.send({ type: "queue_update", steering: [], followUp: ["取回"] });
  await live.session.stop();
  live.message({ role: "user", content: "取回", timestamp: 42 });
  expect(live.entries()).toStrictEqual([
    { id: commandId, kind: "user", text: "/handled" },
    { id, kind: "user", text: "/handled", timestamp: 9 },
    { id, kind: "user", text: "取回" },
    { id, kind: "notice", text: "已停止。" },
    { id, kind: "user", text: "取回", timestamp: 42 },
  ]);
});

test("META-04 工具耗时对应调用 ID，实时与历史都只采用执行结果的 durationMs", async ({
  onTestFinished,
}) => {
  const live = await openMetadataSession();
  onTestFinished(live.close);
  const calls = ["a", "b", "c", "d"];
  const durations = [28, 0, undefined, -1];
  const assistant = {
    role: "assistant",
    timestamp: 1,
    durationMs: 500,
    content: calls.map((id) => ({ type: "toolCall", id, name: "read", arguments: {} })),
  };
  for (const toolCallId of calls)
    live.send({ type: "tool_execution_start", toolCallId, toolName: "read", args: {} });
  const results = calls
    .map((toolCallId, index) => ({
      role: "toolResult",
      toolCallId,
      toolName: "read",
      content: [text(toolCallId)],
      isError: index === 3,
      timestamp: 100 + index,
      durationMs: durations[index],
    }))
    .reverse();
  for (const result of results)
    live.send({ type: "tool_execution_end", ...result, result: { content: result.content } });
  const expected = calls.map((call, index) => ({
    id,
    kind: "tool",
    name: "read",
    input: "{}",
    output: call,
    status: index === 3 ? "error" : "done",
    ...(index < 2 ? { durationMs: durations[index] } : {}),
  }));
  expect.soft(live.entries()).toStrictEqual(expected);
  const reloaded = await openMetadataSession(savedMessages([assistant, ...results]));
  onTestFinished(reloaded.close);
  expect(reloaded.entries()).toStrictEqual(expected);
});
