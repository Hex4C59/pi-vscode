// RPC 属性测试：用生成的消息与切点验证 JSONL 分帧、请求匹配和事件交付。
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { setImmediate as flushIo } from "node:timers/promises";
import type {
  RpcCommand,
  RpcExtensionUIRequest,
  RpcResponse,
} from "@earendil-works/pi-coding-agent";
import fc from "fast-check";
import { expect, test, vi } from "vitest";
import { PiRpc, readJsonLines, type PiEvent } from "../../src/host/pi/piRpc";
import { createRpcProcess } from "../fixtures/rpcProcess";

vi.mock("node:child_process", { spy: true });

/** 属性用例只关心协议，用同一个占位启动参数。 */
function launch(cwd: string) {
  return { nodePath: "fixture", args: [], cwd, env: process.env };
}

test("RPC-P01 合法消息收到 LF 后才按顺序交付一次", () => {
  const texts = fc.array(fc.string({ unit: "grapheme", maxLength: 24 }), {
    minLength: 1,
    maxLength: 6,
  });
  const cuts = fc.array(fc.nat(), { maxLength: 20 });
  const depth = fc.integer({ min: 6, max: 12 });
  const seed = process.env.FC_SEED;

  fc.assert(
    fc.property(texts, cuts, depth, (texts, cuts, depth) => {
      const messages = texts.map((text, index): PiEvent => ({
        type: "extension_error",
        extensionPath: `/fixture/${index}.ts`,
        error: `${index}:片🙂\u2028\u2029\n\r\t"\\${text}`,
      }));
      let nested: object = {};
      for (let level = 0; level < depth; level++) nested = { child: nested };
      messages.push({
        type: "tool_execution_start",
        toolName: "fixture",
        toolCallId: "fixture-call",
        args: { empty: {}, nested },
      });
      const lines = messages.map((message) => Buffer.from(JSON.stringify(message) + "\n"));
      let offset = 0;
      const messageEnds = lines.map((line) => (offset += line.length));
      const bytes = Buffer.concat(lines);
      const beforeLastLf = bytes.length - 1;
      // 每次都拆开 CJK 和 emoji，并检查每个 LF 到达前后的交付结果。
      const variedEnds = [
        ...new Set([
          bytes.indexOf("片") + 1,
          bytes.indexOf("🙂") + 2,
          ...messageEnds.flatMap((end) => [end - 1, end]),
          ...cuts.map((cut) => 1 + (cut % beforeLastLf)),
        ]),
      ].sort((a, b) => a - b);
      const byteEnds = Array.from({ length: bytes.length }, (_, index) => index + 1);

      for (const chunkEnds of [[bytes.length], variedEnds, byteEnds]) {
        const stream = new PassThrough();
        const received: unknown[] = [];
        readJsonLines(stream, (record) => received.push(record));
        let start = 0;
        for (const end of chunkEnds) {
          stream.write(bytes.subarray(start, end));
          start = end;
          expect(received).toStrictEqual(messages.filter((_, index) => messageEnds[index] <= end));
        }
        stream.end();
      }
    }),
    {
      numRuns: 300,
      seed: seed === undefined ? undefined : Number(seed),
      path: process.env.FC_PATH,
    },
  );
});

type Commands = "set_session_name" | "get_last_assistant_text";
type Command = Extract<RpcCommand, { type: Commands }>;
type Success = Extract<RpcResponse, { success: true; command: Commands }>;
type Frame = { record: RpcResponse | RpcExtensionUIRequest; completes?: number };
type Settlement = { request: number; frame: number } & ({ reply: Success } | { error: string });

const requests = fc.array(
  fc.record({
    text: fc.string({ unit: "grapheme", maxLength: 16 }),
    setName: fc.boolean(),
    priority: fc.nat(31),
    cut: fc.nat(127),
  }),
  { minLength: 2, maxLength: 6 },
);

test("T013 RPC 每个请求只由同 ID 同命令的响应结算，事件独立交付", async () => {
  const seed = process.env.FC_SEED;
  const path = process.env.FC_PATH;
  await fc.assert(
    fc.asyncProperty(requests, async (samples) => {
      const { child, stdout, close } = createRpcProcess();
      vi.mocked(spawn).mockReturnValueOnce(child);
      const sent: Buffer[] = [];
      child.stdin.on("data", (chunk: Buffer) => sent.push(chunk));
      const events: PiEvent[] = [];
      const rpc = new PiRpc(
        launch("."),
        (event) => events.push(event),
        () => undefined,
      );
      // 让前两条共用命令名，以便从各自的 ID 和数据看出响应串线。
      const commands = samples.map(({ text, setName }, index): Command =>
        index >= 2 && setName
          ? { type: "set_session_name", name: `会话 ${text}` }
          : { type: "get_last_assistant_text" },
      );
      let frame = -1;
      const settled: Settlement[] = [];
      const pending = commands.map((command, request) =>
        rpc.request<Commands>(command).then(
          (reply) => settled.push({ request, frame, reply }),
          (error: Error) => settled.push({ request, frame, error: error.message }),
        ),
      );

      try {
        const lines = Buffer.concat(sent).toString("utf8").split("\n");
        expect(lines.pop(), "每条请求均以 LF 结尾").toBe("");
        const framesSent = lines.map((line) => JSON.parse(line) as Command & { id: string });
        expect(
          framesSent.map(({ id, ...command }) => {
            expect(id).toEqual(expect.any(String));
            expect(id).not.toBe("");
            return command;
          }),
        ).toStrictEqual(commands);
        const ids = framesSent.map(({ id }) => id);
        expect(new Set(ids).size).toBe(commands.length);

        const replies = commands.map(({ type }, index): Success => {
          const base = { id: ids[index], type: "response", success: true } as const;
          return type === "set_session_name"
            ? { ...base, command: type }
            : {
                ...base,
                command: type,
                data: { text: `回复${index}片🙂\u2028${samples[index].text}` },
              };
        });
        const notices = samples.map(({ text }, index): RpcExtensionUIRequest => ({
          id: `notice-${index}`,
          type: "extension_ui_request",
          method: "notify",
          message: `通知${index}片🙂\u2029\n${text}`,
        }));
        const order = samples
          .map(({ priority }, index) => ({ priority, index }))
          .sort((a, b) => a.priority - b.priority || b.index - a.index)
          .map(({ index }) => index);
        if (order.every((request, index) => request === index)) order.reverse();

        const wrongCommand: RpcResponse = {
          id: ids[0],
          type: "response",
          command: "set_session_name",
          success: true,
        };
        const frames: Frame[] = [{ record: { ...replies[0], id: ids.join(":") + ":" } }];
        for (const request of order) {
          // 给仍在等待的 ID 发一条不同命令的合法响应帧，再交付真正的回执。
          if (request === 0) frames.push({ record: wrongCommand });
          frames.push(
            { record: notices[request] },
            { record: replies[request], completes: request },
          );
        }
        frames.push({ record: replies[order[0]] });

        for (const [index, { record }] of frames.entries()) {
          frame = index;
          const bytes = Buffer.from(JSON.stringify(record) + "\n");
          const emoji = bytes.indexOf("🙂");
          const cut =
            emoji === -1
              ? 1 + (samples[index % samples.length].cut % (bytes.length - 1))
              : emoji + 2;
          stdout.write(bytes.subarray(0, cut));
          stdout.write(bytes.subarray(cut));
          await flushIo();
        }
        expect(events).toStrictEqual(order.map((request) => notices[request]));
        const expected = frames.flatMap(({ completes }, frame) =>
          completes === undefined ? [] : [{ request: completes, frame, reply: replies[completes] }],
        );
        expect(settled, "每个请求只在匹配的响应帧结算一次").toStrictEqual(expected);
      } finally {
        close();
        await Promise.all(pending);
      }
    }),
    {
      numRuns: 300,
      seed: seed === undefined ? undefined : Number(seed),
      path,
      endOnFailure: path !== undefined,
    },
  );
});

test("T017 等待退出直到进程的 stdio 关闭", async () => {
  const { child, close } = createRpcProcess();
  vi.mocked(spawn).mockReturnValueOnce(child);
  const rpc = new PiRpc(
    launch("."),
    () => undefined,
    () => undefined,
  );
  let exited = false;
  const waiting = rpc.waitForExit().then(() => (exited = true));
  try {
    EventEmitter.prototype.emit.call(child, "exit", 0, null);
    await flushIo();
    expect(exited).toBe(false);
    close();
    await waiting;
    expect(exited).toBe(true);
    await rpc.waitForExit();
  } finally {
    close();
  }
});
