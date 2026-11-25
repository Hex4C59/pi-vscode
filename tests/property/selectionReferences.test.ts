// 混合引用属性：生成有效的行范围、Unicode 正文和草稿回执顺序。
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import fc from "fast-check";
import { expect, test } from "vitest";
import type {
  SidebarFileReference,
  SidebarReference,
  SidebarSelectionReference,
} from "../../src/contracts/sidebar";
import { createAttachments } from "../../src/host/vscode/attachments";
import {
  createSidebarState as initial,
  sidebarReducer as reduce,
  type SidebarState,
} from "../../src/webview/sidebarState";
const scopeId = "test-scope";
const settings = {
  numRuns: 300,
  seed: process.env.FC_SEED === undefined ? undefined : Number(process.env.FC_SEED),
  path: process.env.FC_PATH,
  endOnFailure: process.env.FC_PATH !== undefined,
};
const line = fc
  .array(fc.constantFrom("a", " ", "😀", "文", "`", "````"), { minLength: 1, maxLength: 8 })
  .map((chunks) => chunks.join(""));
const lines = fc.array(line, { minLength: 1, maxLength: 5 });

test("SELECTION-P01 只有当前宿主的选区可入草稿，混合引用受草稿回执保护", () => {
  fc.assert(
    fc.property(
      line,
      fc.nat(99),
      fc.constantFrom("none", "remove", "add", "scope"),
      fc.boolean(),
      fc.boolean(),
      (text, start, edit, matching, accepted) => {
        const file: SidebarFileReference = { kind: "file", id: "file", path: "src/file.txt" };
        const selection: SidebarSelectionReference = {
          kind: "selection",
          id: "selection",
          path: "src/example.ts",
          startLine: start + 1,
          endLine: start + 2,
        };
        const draft = initial(text, scopeId, [file]);
        const add = (state: SidebarState, reference: SidebarSelectionReference, scope = scopeId) =>
          reduce(state, { type: "selection_added", scopeId: scope, reference });
        expect(add(draft, selection, "old-scope")).toBe(draft);
        const mixed = add(draft, selection);
        expect(mixed, "选区应追加为引用，原草稿文字保持原样").toMatchObject({
          draft: text,
          references: [file, selection],
        });
        expect(add(mixed, selection)).toBe(mixed);

        let current = reduce(mixed, { type: "submit", requestId: "sent" });
        let expected: SidebarReference[] = [file, selection];
        if (edit === "remove") {
          current = reduce(current, { type: "remove_reference", id: selection.id });
          expected = [file];
        }
        if (edit === "add") {
          const extra = { ...selection, id: "another-selection" };
          current = add(current, extra);
          expected = [file, selection, extra];
        }
        if (edit === "scope") {
          current = reduce(current, { type: "reference_scope", scopeId: "new-scope" });
          expect(add(current, selection)).toBe(current);
          expected = [];
        }
        current = reduce(current, {
          type: "prompt_result",
          requestId: matching ? "sent" : "old",
          accepted,
          ...(accepted ? {} : { error: "文件已删除" }),
        });
        const clear = matching && accepted && edit === "none";
        expect(current.draft).toBe(clear ? "" : text);
        expect(current.references).toEqual(clear ? [] : expected);
      },
    ),
    settings,
  );
});

test("SELECTION-P02 混合提问保留标签、围栏与快照顺序", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-selection-property-"));
  const source = join(root, "source.txt");
  const file = join(root, "context.txt");
  try {
    await writeFile(source, "磁盘上的选区源");
    await writeFile(file, "尚未更新");
    const attachments = createAttachments({
      root,
      findFiles: async () => [file],
      owns: () => true,
    });
    const [fileRef] = await attachments.search("context", new AbortController().signal);
    await fc.assert(
      fc.asyncProperty(
        fc.nat(99),
        lines,
        lines,
        fc.boolean(),
        fc.boolean(),
        async (start, selectionLines, fileLines, atLineStart, reverse) => {
          const separator = atLineStart ? "\r\n" : "\n";
          const text = selectionLines.join(separator) + (atLineStart ? separator : "");
          const end = atLineStart
            ? { line: start + selectionLines.length, character: 0 }
            : { line: start + selectionLines.length - 1, character: selectionLines.at(-1)!.length };
          const selection = await attachments.addSelection({
            file: source,
            start: { line: start, character: 0 },
            end,
            text,
          });
          expect([selection.startLine, selection.endLine]).toEqual([
            start + 1,
            start + selectionLines.length,
          ]);
          const endLabel = selectionLines.length > 1 ? `-${start + selectionLines.length}` : "";
          const expected = [
            { label: `source.txt:${start + 1}${endLabel}`, text },
            { label: "context.txt", text: fileLines.join("\n") },
          ];
          const ids = [selection.id, fileRef!.id];
          if (reverse) {
            expected.reverse();
            ids.reverse();
          }
          await writeFile(file, fileLines.join("\n"));
          const question = "核对 🧪";
          const { text: prompt } = await attachments.preparePrompt(question, ids);
          expect(prompt).toMatch(/^核对 🧪\n\n引用：\n\n/u);
          let rest = prompt.slice(`${question}\n\n引用：\n\n`.length);
          for (const entry of expected) {
            const prefix = `${JSON.stringify(entry.label)}\n`;
            expect(rest.startsWith(prefix)).toBe(true);
            rest = rest.slice(prefix.length);
            const fence = rest.slice(0, rest.indexOf("\n"));
            expect(fence).toMatch(/^`{3,}$/u);
            expect(entry.text).not.toContain(fence);
            const block = `${fence}\n${entry.text}\n${fence}`;
            expect(rest.startsWith(block)).toBe(true);
            rest = rest.slice(block.length).replace(/^\n\n/u, "");
          }
          expect(rest).toBe("");
        },
      ),
      settings,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
