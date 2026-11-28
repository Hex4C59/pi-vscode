// 诊断属性：验证覆盖范围、候选顺序、UTF-8 上限和快照的发送顺序。
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import fc from "fast-check";
import { expect, test } from "vitest";
import { createAttachments } from "../../src/host/vscode/attachments";
import { diagnosticChoices, type DiagnosticCandidate } from "../../src/host/vscode/diagnostics";

const coord = fc.record({
  line: fc.integer({ min: 0, max: 8 }),
  character: fc.integer({ min: 0, max: 4 }),
});
const position = (p: { line: number; character: number }) => 5 * p.line + p.character;
const candidate = fc.tuple(coord, coord, fc.constantFrom(0, 1, 2, 3), fc.string()).map(
  ([a, b, severity, message]) =>
    ({
      range: position(a) <= position(b) ? { start: a, end: b } : { start: b, end: a },
      severity,
      message,
    }) satisfies DiagnosticCandidate,
);

test("DIAGNOSTIC-P01 候选覆盖光标行，按等级与起点稳定排序", () => {
  fc.assert(
    fc.property(fc.array(candidate), fc.integer({ min: 0, max: 8 }), (items, line) => {
      const matches = items.filter(({ range }) => {
        const a = position(range.start),
          b = position(range.end);
        return a === b ? Math.floor(a / 5) === line : a < 5 * (line + 1) && b > 5 * line;
      });
      matches.sort(
        (a, b) => a.severity - b.severity || position(a.range.start) - position(b.range.start),
      );
      expect(diagnosticChoices(items, line).map((item) => item.diagnostic)).toEqual(matches);
    }),
    { numRuns: 300 },
  );
});

test("DIAGNOSTIC-P02 多字节消息与代码共享 32 KiB，快照按提交顺序发送", async () => {
  const root = await mkdtemp(join(tmpdir(), "diag-property-"));
  const file = join(root, "source.ts");
  try {
    await writeFile(file, "磁盘版本");
    await fc.assert(
      fc.asyncProperty(
        fc.string({ unit: "grapheme", maxLength: 30 }),
        fc.boolean(),
        fc.boolean(),
        async (prefix, extra, reverse) => {
          const store = createAttachments({ root, findFiles: async () => [], owns: () => true });
          const snapshot = {
            file,
            startLine: 1,
            endLine: 1,
            severity: "Hint" as const,
            message: "原文" + prefix,
            codeText: "代码",
          };
          snapshot.codeText += "x".repeat(
            32768 +
              Number(extra) -
              new TextEncoder().encode(snapshot.message + snapshot.codeText).length,
          );
          if (extra) {
            await expect(store.addDiagnostic(snapshot)).rejects.toThrow("32 KiB");
            return;
          }
          const first = await store.addDiagnostic(snapshot);
          const original = snapshot.codeText;
          snapshot.codeText = "第二次添加";
          const second = await store.addDiagnostic(snapshot);
          const order = reverse ? [second, first] : [first, second];
          const { text } = await store.preparePrompt(
            "问题",
            order.map((r) => r.id),
          );
          expect(text).toContain(original);
          expect(text).toContain("第二次添加");
          expect(text.indexOf(original) < text.indexOf("第二次添加")).toBe(!reverse);
          expect(text).not.toContain("磁盘版本");
        },
      ),
      { numRuns: 300 },
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
