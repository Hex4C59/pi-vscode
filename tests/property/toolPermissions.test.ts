// 工具权限属性测试：从真实工厂验证来源、模式、审批等待和取消后的执行结果。
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import {
  createEditToolDefinition,
  createWriteToolDefinition,
  type ToolCallEvent,
} from "@earendil-works/pi-coding-agent";
import fc from "fast-check";
import { expect, test, vi } from "vitest";
import { writeApprovalTitle } from "../../src/host/pi/writeApprovalProtocol";
import {
  createToolPermissionsFixture,
  permissionTool,
  type Invocation,
  type PermissionMode,
} from "../fixtures/toolPermissions";

const readTools = ["read", "grep", "find", "ls"] as const;
const text = fc.string({ unit: "grapheme", maxLength: 24 });
const calls = fc.record({ text, id: fc.uuid(), nested: fc.boolean() });
const thirdPartySource = fc.constantFrom("local", "sdk", "npm:permission-fixture");

function runs(numRuns = 300) {
  const seed = process.env.FC_SEED;
  const path = process.env.FC_PATH;
  return { numRuns, ...(seed ? { seed: Number(seed) } : {}), ...(path ? { path } : {}) };
}

function inputFor(tool: string, value: string): Record<string, unknown> {
  switch (tool) {
    case "read":
      return { path: "sample.txt" };
    case "ls":
      return { path: "." };
    case "grep":
      return { pattern: value, path: ".", literal: true };
    case "find":
      return { pattern: "*.txt", path: "." };
    case "bash":
    case "powershell":
      return { command: `echo ${JSON.stringify(value)}` };
    case "edit":
      return { path: "sample.txt", edits: [{ oldText: "before\n", newText: `after:${value}\n` }] };
    case "write":
      return { path: "sample.txt", content: `after:${value}\n` };
    default:
      return { text: value, options: { nested: [value, false, null] } };
  }
}

function toolCall(
  tool: string,
  sample: { text: string; id: string; nested: boolean },
): ToolCallEvent {
  return {
    type: "tool_call",
    toolName: tool,
    toolCallId: sample.nested ? `${sample.id}/1` : sample.id,
    ...(sample.nested ? { parentToolCallId: sample.id } : {}),
    input: inputFor(tool, sample.text),
  };
}

function expectAllowed(invocation: Invocation) {
  expect(invocation.outcome, "许可必须真正到达工具执行").toMatchObject({ kind: "executed" });
  expect(invocation.decision?.block).not.toBe(true);
}

function expectBlocked(invocation: Invocation) {
  expect(invocation.decision, "权限钩子应返回 block，而非执行后报告错误").toMatchObject({
    block: true,
    reason: expect.any(String),
  });
  expect(invocation.decision?.reason?.trim()).not.toBe("");
  expect(invocation.outcome).toEqual({ kind: "blocked" });
}

function expectCancelled(invocation: Invocation) {
  expect(invocation.settled, "取消应结束等待，不能依赖用户再回答").toBe(true);
  expect(invocation.outcome?.kind).toMatch(/^(blocked|failed)$/);
  if (invocation.outcome?.kind === "failed") {
    expect(invocation.outcome.error).toBeInstanceOf(Error);
  }
}

async function waitForFileCall(
  fixture: Awaited<ReturnType<typeof createToolPermissionsFixture>>,
  invocation: Invocation,
) {
  await vi.waitFor(
    () => expect(invocation.settled || fixture.confirmations.length > 0).toBe(true),
    { interval: 1, timeout: 1_000 },
  );
}

async function fileFixture(mode: PermissionMode, tool: "edit" | "write") {
  const cwd = await mkdtemp(join(tmpdir(), "pi-tool-permissions-"));
  const path = join(cwd, "sample.txt");
  await writeFile(path, "before\n", "utf8");
  const fixture = await createToolPermissionsFixture({
    mode,
    cwd,
    tools: [permissionTool(tool, "builtin")],
    nativeTools: [tool === "edit" ? createEditToolDefinition(cwd) : createWriteToolDefinition(cwd)],
  });
  return {
    ...fixture,
    path,
    async dispose() {
      await fixture.dispose();
      await rm(cwd, { recursive: true, force: true });
    },
  };
}

test.each(readTools)("PERMISSIONS-P01 内置 %s 在只读和确认模式直接执行", async (tool) => {
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom<PermissionMode>("read_only", "confirm"),
      calls,
      async (mode, sample) => {
        const fixture = await createToolPermissionsFixture({
          mode,
          tools: [permissionTool(tool, "builtin")],
        });
        try {
          const event = toolCall(tool, sample);
          const invocation = fixture.begin(event);
          await setImmediate();
          expectAllowed(invocation);
          expect(fixture.effects).toEqual([event]);
          expect(fixture.confirmations).toEqual([]);
        } finally {
          await fixture.dispose();
        }
      },
    ),
    runs(),
  );
});

test.each([
  ["bash", "builtin"],
  ["powershell", "builtin"],
  ["extension_tool", "local"],
])("PERMISSIONS-P02 只读模式阻止 %s 且没有执行副作用", async (tool, source) => {
  await fc.assert(
    fc.asyncProperty(calls, async (sample) => {
      const fixture = await createToolPermissionsFixture({
        mode: "read_only",
        tools: [permissionTool(tool, source, { readOnlyHint: true })],
      });
      try {
        const invocation = fixture.begin(toolCall(tool, sample));
        await setImmediate();
        expectBlocked(invocation);
        expect(fixture.effects).toEqual([]);
        expect(fixture.confirmations).toEqual([]);
      } finally {
        await fixture.dispose();
      }
    }),
    runs(),
  );
});

for (const mode of ["read_only", "confirm"] as const) {
  test.each([...readTools, "edit", "write"])(
    `PERMISSIONS-P03 ${mode} 的同名第三方 %s 不能按内置工具放行`,
    async (tool) => {
      await fc.assert(
        fc.asyncProperty(
          calls,
          thirdPartySource,
          fc.boolean(),
          async (sample, source, approved) => {
            const fixture = await createToolPermissionsFixture({
              mode,
              tools: [permissionTool(tool, source, { readOnlyHint: true })],
            });
            try {
              const event = toolCall(tool, sample);
              const invocation = fixture.begin(event);
              await setImmediate();
              if (mode === "read_only") {
                expectBlocked(invocation);
                expect(fixture.confirmations).toEqual([]);
              } else {
                expect(invocation.settled, "第三方工具应等待用户确认").toBe(false);
                expect(fixture.effects).toEqual([]);
                expect(fixture.confirmations).toHaveLength(1);
                const request = fixture.confirmations[0];
                expect(request.title).toBe("pi-vscode.tool-approval");
                expect(JSON.parse(request.message)).toEqual({
                  callId: event.toolCallId,
                  tool,
                  input: JSON.stringify(event.input, null, 2),
                });
                request.answer(approved);
                await invocation.finished;
                if (approved) expectAllowed(invocation);
                else expectBlocked(invocation);
              }
              expect(fixture.effects).toEqual(mode === "confirm" && approved ? [event] : []);
            } finally {
              await fixture.dispose();
            }
          },
        ),
        runs(),
      );
    },
  );
}

test.each(["bash", "powershell", "extension_tool"])(
  "PERMISSIONS-P04 confirm 和默认模式的 %s 只有批准后才执行",
  async (tool) => {
    await fc.assert(
      fc.asyncProperty(calls, fc.boolean(), fc.boolean(), async (sample, approved, useDefault) => {
        const fixture = await createToolPermissionsFixture({
          ...(useDefault ? {} : { mode: "confirm" as const }),
          tools: [permissionTool(tool, tool === "extension_tool" ? "local" : "builtin")],
        });
        try {
          const event = toolCall(tool, sample);
          const invocation = fixture.begin(event);
          await setImmediate();
          expect(invocation.settled, "回答前调用必须保持等待").toBe(false);
          expect(fixture.effects).toEqual([]);
          expect(fixture.confirmations).toHaveLength(1);
          expect(fixture.confirmations[0].title).toBe("pi-vscode.tool-approval");
          expect(JSON.parse(fixture.confirmations[0].message)).toEqual({
            callId: event.toolCallId,
            tool,
            input: JSON.stringify(event.input, null, 2),
          });
          fixture.confirmations[0].answer(approved);
          await invocation.finished;
          if (approved) expectAllowed(invocation);
          else expectBlocked(invocation);
          expect(fixture.effects).toEqual(approved ? [event] : []);
          expect(fixture.confirmations).toHaveLength(1);
        } finally {
          await fixture.dispose();
        }
      }),
      runs(),
    );
  },
);

test("PERMISSIONS-P05 auto 对任意来源的工具不插入确认", async () => {
  await fc.assert(
    fc.asyncProperty(
      calls,
      fc.oneof(
        fc.record({
          tool: fc.constantFrom(...readTools, "bash", "powershell", "extension_tool"),
          source: fc.constantFrom("builtin", "local", "sdk", "npm:permission-fixture"),
        }),
        fc.record({ tool: fc.constantFrom("edit", "write"), source: thirdPartySource }),
      ),
      async (sample, { tool, source }) => {
        const fixture = await createToolPermissionsFixture({
          mode: "auto",
          tools: [permissionTool(tool, source)],
        });
        try {
          const event = toolCall(tool, sample);
          const invocation = fixture.begin(event);
          await setImmediate();
          expectAllowed(invocation);
          expect(fixture.confirmations).toEqual([]);
          expect(fixture.effects).toEqual([event]);
        } finally {
          await fixture.dispose();
        }
      },
    ),
    runs(),
  );
});

test.each(readTools)("PERMISSIONS-P06 每次 %s 调用读取最新来源，覆盖后重新限制", async (tool) => {
  await fc.assert(
    fc.asyncProperty(
      calls,
      fc.constantFrom<PermissionMode>("read_only", "confirm"),
      thirdPartySource,
      async (sample, mode, source) => {
        const fixture = await createToolPermissionsFixture({
          mode,
          tools: [permissionTool(tool, "builtin")],
        });
        try {
          for (const [index, currentSource] of ["builtin", source, "builtin"].entries()) {
            fixture.replaceTool(permissionTool(tool, currentSource, { readOnlyHint: true }));
            const readsBefore = fixture.toolReads;
            const event = toolCall(tool, { ...sample, id: `${sample.id}-${index}` });
            const effectsBefore = fixture.effects.length;
            const invocation = fixture.begin(event);
            await setImmediate();
            if (currentSource === "builtin") expectAllowed(invocation);
            else if (mode === "read_only") expectBlocked(invocation);
            else {
              expect(invocation.settled).toBe(false);
              const request = fixture.confirmations.at(-1)!;
              request.answer(false);
              await invocation.finished;
              expectBlocked(invocation);
            }
            expect(fixture.effects.length).toBe(
              effectsBefore + (currentSource === "builtin" ? 1 : 0),
            );
            expect(
              fixture.toolReads,
              "不能复用 session_start 或上一次调用缓存的来源",
            ).toBeGreaterThan(readsBefore);
          }
        } finally {
          await fixture.dispose();
        }
      },
    ),
    runs(),
  );
});

for (const end of ["allow", "deny", "cancel"] as const) {
  test.each(["edit", "write"] as const)(
    `PERMISSIONS-P07 confirm 的内置 %s 仅走写前 Diff：${end}`,
    async (tool) => {
      await fc.assert(
        fc.asyncProperty(calls, async (sample) => {
          const fixture = await fileFixture("confirm", tool);
          try {
            expect(fixture.tool(tool)?.sourceInfo.source, "覆盖后的工具来源已经是本扩展").toBe(
              "local",
            );
            const event = toolCall(tool, sample);
            const invocation = fixture.begin(event);
            await waitForFileCall(fixture, invocation);
            expect(invocation.settled).toBe(false);
            expect(invocation.decision?.block).not.toBe(true);
            expect(await readFile(fixture.path, "utf8")).toBe("before\n");
            expect(fixture.confirmations).toHaveLength(1);
            const request = fixture.confirmations[0];
            expect(request.title).toBe(writeApprovalTitle);
            expect(JSON.parse(request.message)).toEqual({
              callId: event.toolCallId,
              tool,
              path: fixture.path,
              before: "before\n",
              after: `after:${sample.text}\n`,
              refreshed: false,
            });
            expect(request.signal).toBe(fixture.controller.signal);
            if (end === "cancel") fixture.controller.abort();
            else request.answer(end === "allow");
            await vi.waitFor(
              () => expect(invocation.settled || fixture.confirmations.length > 1).toBe(true),
              { interval: 1, timeout: 1_000 },
            );
            expect(fixture.confirmations).toHaveLength(1);
            if (end === "allow") expectAllowed(invocation);
            else {
              expect(invocation.outcome?.kind).toBe("failed");
              if (end === "cancel") expect(request.cancelled).toBe(true);
            }
            expect(await readFile(fixture.path, "utf8")).toBe(
              end === "allow" ? `after:${sample.text}\n` : "before\n",
            );
          } finally {
            await fixture.dispose();
          }
        }),
        runs(60),
      );
    },
    15_000,
  );
}

for (const mode of ["read_only", "auto"] as const) {
  test.each(["edit", "write"] as const)(
    `PERMISSIONS-P08 ${mode} 的内置 %s 不进入 Diff 等待`,
    async (tool) => {
      await fc.assert(
        fc.asyncProperty(calls, async (sample) => {
          const fixture = await fileFixture(mode, tool);
          try {
            const invocation = fixture.begin(toolCall(tool, sample));
            await waitForFileCall(fixture, invocation);
            if (mode === "read_only") expectBlocked(invocation);
            else expectAllowed(invocation);
            expect(fixture.confirmations).toEqual([]);
            expect(await readFile(fixture.path, "utf8")).toBe(
              mode === "auto" ? `after:${sample.text}\n` : "before\n",
            );
            if (mode === "read_only") expect(fixture.effects).toEqual([]);
          } finally {
            await fixture.dispose();
          }
        }),
        runs(60),
      );
    },
    15_000,
  );
}

test("PERMISSIONS-P09 停止取消通用审批并阻止执行，迟到批准无效", async () => {
  await fc.assert(
    fc.asyncProperty(calls, fc.constantFrom("bash", "extension_tool"), async (sample, tool) => {
      const fixture = await createToolPermissionsFixture({
        mode: "confirm",
        tools: [permissionTool(tool, tool === "bash" ? "builtin" : "local")],
      });
      try {
        const invocation = fixture.begin(toolCall(tool, sample));
        await setImmediate();
        expect(invocation.settled, "必须先进入真实审批等待").toBe(false);
        expect(fixture.effects).toEqual([]);
        expect(fixture.confirmations).toHaveLength(1);
        const request = fixture.confirmations[0];
        expect(request.title).toBe("pi-vscode.tool-approval");
        expect(request.signal).toBe(fixture.controller.signal);
        fixture.controller.abort();
        await setImmediate();
        expect(request.cancelled).toBe(true);
        expect(request.settled).toBe(true);
        expectCancelled(invocation);
        expect(fixture.effects).toEqual([]);
        request.answer(true);
        await setImmediate();
        expect(fixture.effects).toEqual([]);
      } finally {
        await fixture.dispose();
      }
    }),
    runs(),
  );
});

test.each(["before_call", "after_allow"] as const)(
  "PERMISSIONS-P10 signal 在 %s 取消时工具不执行",
  async (when) => {
    await fc.assert(
      fc.asyncProperty(calls, async (sample) => {
        const fixture = await createToolPermissionsFixture({
          mode: "confirm",
          tools: [permissionTool("bash", "builtin")],
        });
        try {
          if (when === "before_call") fixture.controller.abort();
          const invocation = fixture.begin(toolCall("bash", sample));
          await setImmediate();
          if (when === "after_allow") {
            expect(invocation.settled).toBe(false);
            expect(fixture.confirmations).toHaveLength(1);
            fixture.confirmations[0].answer(true);
            fixture.controller.abort();
            await setImmediate();
          }
          expectCancelled(invocation);
          expect(fixture.effects).toEqual([]);
          if (when === "before_call") expect(fixture.confirmations).toEqual([]);
        } finally {
          await fixture.dispose();
        }
      }),
      runs(),
    );
  },
);

test.each(["edit", "write"] as const)(
  "PERMISSIONS-P11 本扩展注册的 %s 被第三方覆盖后必须重新确认",
  async (tool) => {
    await fc.assert(
      fc.asyncProperty(calls, async (sample) => {
        const fixture = await createToolPermissionsFixture({
          mode: "confirm",
          tools: [permissionTool(tool, "builtin")],
        });
        try {
          expect(fixture.tool(tool)?.sourceInfo.source).toBe("local");
          const ownPath = fixture.tool(tool)!.sourceInfo.path;
          const replacement = permissionTool(tool, "local", { readOnlyHint: true });
          expect(replacement.sourceInfo.path).not.toBe(ownPath);
          fixture.replaceTool(replacement);
          const invocation = fixture.begin(toolCall(tool, sample));
          await setImmediate();
          expect(invocation.settled, "同名和相同 source 字符串不能继承本扩展的 Diff 豁免").toBe(
            false,
          );
          expect(fixture.effects).toEqual([]);
          expect(fixture.confirmations).toHaveLength(1);
          expect(fixture.confirmations[0].title).toBe("pi-vscode.tool-approval");
          fixture.confirmations[0].answer(false);
          await invocation.finished;
          expectBlocked(invocation);
          expect(fixture.effects).toEqual([]);
        } finally {
          await fixture.dispose();
        }
      }),
      runs(),
    );
  },
);
