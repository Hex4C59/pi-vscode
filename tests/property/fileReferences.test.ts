// 文件引用属性测试：生成合法查询、异步回执与文本，检查候选绑定和提交清理。
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import fc from "fast-check";
import { expect, test, vi } from "vitest";
import {
  createSidebarState,
  sidebarReducer,
  type SidebarState,
} from "../../src/webview/sidebarState";

type Reference = { id: string; path: string };
type Query = { start: number; end: number; query: string };
type FileState = SidebarState & {
  fileScope: string;
  fileReferences: Reference[];
  fileSearch?: { items?: Reference[] };
  promptError?: string;
};

// 用公开入口验证新消息，测试在尚未声明这些消息的基线上也能运行。
const reduce = sidebarReducer as (state: SidebarState, event: object) => FileState;
const initial = createSidebarState as (
  draft: string,
  scopeId?: string,
  files?: Reference[],
) => FileState;

const scopeId = "files-a";
const item = { id: "file-1", path: "src/示例 draft.txt" };
const word = fc
  .array(fc.constantFrom("a", "文", "😀", "é", "[", "/", "@", "-"), {
    maxLength: 12,
  })
  .map((chunks) => chunks.join(""));
const left = fc
  .tuple(word, fc.constantFrom("", " ", "\t", "\n"))
  .map(([text, space]) => (space ? text + space : ""));
const right = fc.tuple(fc.constantFrom("", " ", "\n", "续"), word).map((parts) => parts.join(""));
const fileList = fc
  .uniqueArray(fc.nat(100), { minLength: 1, maxLength: 4 })
  .map((ids) => ids.map((id) => ({ id: `file-${id}`, path: `docs/文本 ${id}.md` })));
const settings = {
  numRuns: 300,
  seed: process.env.FC_SEED === undefined ? undefined : Number(process.env.FC_SEED),
  path: process.env.FC_PATH,
  endOnFailure: process.env.FC_PATH !== undefined,
};

function start(state: SidebarState, requestId: string, query: Query, scope = scopeId) {
  return reduce(state, { type: "file_search", requestId, scopeId: scope, query });
}

function result(state: SidebarState, requestId: string, scope = scopeId, items = [item]) {
  return reduce(state, { type: "file_search_result", requestId, scopeId: scope, items });
}

function choose(state: SidebarState, requestId: string, id = item.id) {
  return reduce(state, { type: "choose_file", requestId, id });
}

test("FILES-P01 当前范围才可显示和选择候选，范围外的文字完整保留", async () => {
  const queryPath = "../../src/webview/fileReferenceQuery";
  fc.assert(
    fc.property(
      left,
      word,
      right,
      fc.constantFrom("edit", "caret", "close", "scope"),
      fc.boolean(),
      (before, needle, after, change, oldFirst) => {
        const draft = `${before}@${needle}${after}`;
        const query = {
          start: before.length,
          end: before.length + 1 + needle.length,
          query: needle,
        };
        const active = start(initial(draft, scopeId), "request-old", query);
        expect(active?.fileSearch, "应登记当前文件查询").toBeDefined();
        const transition = () => {
          if (change === "edit") return reduce(active, { type: "edit", text: `${draft}\n` });
          if (change === "caret")
            return start(active, "request-caret", { ...query, end: query.start + 1, query: "" });
          if (change === "close") return reduce(active, { type: "close_file_search" });
          return reduce(active, { type: "file_reference_scope", scopeId: "files-b" });
        };
        let changed = transition();
        changed = result(changed, "request-old");
        expect(changed.fileSearch?.items).toBeUndefined();
        const ignoredClick = choose(changed, "request-old");
        expect(ignoredClick.draft).toBe(change === "edit" ? `${draft}\n` : draft);
        expect(ignoredClick.fileReferences).toEqual([]);

        const next = start(active, "request-current", query, scopeId);
        const deliverOld = (state: SidebarState) =>
          result(state, "request-old", scopeId, [{ id: "old", path: "old.txt" }]);
        const deliverCurrent = (state: SidebarState) => result(state, "request-current");
        const wrongScope = result(next, "request-current", "files-b");
        expect(wrongScope.fileSearch?.items).toBeUndefined();
        const current = oldFirst
          ? deliverCurrent(deliverOld(next))
          : deliverOld(deliverCurrent(next));
        expect(current.fileSearch?.items, "应交付发起范围的当前候选").toEqual([item]);
        const selected = choose(current, "request-current");
        expect(selected).toMatchObject({ draft: before + after, fileReferences: [item] });
        expect(selected.fileSearch).toBeUndefined();
        const again = reduce(selected, { type: "edit", text: draft });
        expect(
          choose(result(start(again, "request-again", query), "request-again"), "request-again")
            .fileReferences,
        ).toEqual([item]);
      },
    ),
    settings,
  );

  expect(
    existsSync(resolve("src/webview/fileReferenceQuery.ts")),
    "输入框应识别光标处的 @ 查询",
  ).toBe(true);
  const { getFileReferenceQuery } = await vi.importActual<{
    getFileReferenceQuery(draft: string, from: number, to: number): Query | undefined;
  }>(queryPath);
  fc.assert(
    fc.property(left, word, right, (before, needle, after) => {
      const draft = `${before}@${needle}${after}`;
      const end = before.length + needle.length + 1;
      expect(getFileReferenceQuery(draft, end, end)).toEqual({
        start: before.length,
        end,
        query: needle,
      });
      expect(getFileReferenceQuery(draft, end - 1, end)).toBeUndefined();
      expect(
        getFileReferenceQuery(
          `mail${draft.slice(before.length)}`,
          5 + needle.length,
          5 + needle.length,
        ),
      ).toBeUndefined();
      expect(getFileReferenceQuery(`${draft.slice(0, end)}\n`, end + 1, end + 1)).toBeUndefined();
    }),
    settings,
  );
});

test("FILES-P02 匹配且未编辑的成功回执才清理文字和引用", () => {
  fc.assert(
    fc.property(
      fileList,
      word,
      fc.constantFrom("none", "text", "text-back", "remove", "remove-back"),
      fc.boolean(),
      fc.boolean(),
      (files, words, change, matching, accepted) => {
        const text = `问题 ${words}`;
        let state = reduce(initial(text, scopeId, files), { type: "submit", requestId: "sent" });
        expect(state.fileReferences, "提交时应保留已选引用").toEqual(files);
        const temporary = `${text}修改`;
        let draft = text;
        let references = files;
        if (change === "text" || change === "text-back") {
          state = reduce(state, { type: "edit", text: temporary });
          draft = temporary;
          if (change === "text-back") {
            state = reduce(state, { type: "edit", text });
            draft = text;
          }
        }
        if (change === "remove" || change === "remove-back") {
          const last = files.at(-1)!;
          state = reduce(state, { type: "remove_file", id: last.id });
          references = files.slice(0, -1);
          if (change === "remove-back") {
            state = reduce(state, { type: "edit", text: `${text}\n@` });
            const query = { start: text.length + 1, end: text.length + 2, query: "" };
            state = choose(
              result(start(state, "add-back", query), "add-back", scopeId, [last]),
              "add-back",
              last.id,
            );
            state = reduce(state, { type: "edit", text });
            references = files;
          }
        }
        state = reduce(state, {
          type: "prompt_result",
          requestId: matching ? "sent" : "stale",
          accepted,
          ...(accepted ? {} : { error: "文件已删除" }),
        });
        const clear = matching && accepted && change === "none";
        expect(state.draft).toBe(clear ? "" : draft);
        expect(state.fileReferences).toEqual(clear ? [] : references);
        expect(state.pendingPrompt?.requestId).toBe(matching ? undefined : "sent");
        expect(state.promptError).toBe(matching && !accepted ? "文件已删除" : undefined);
      },
    ),
    settings,
  );
});

test("FILES-P01 空关键词查询在草稿换行后失效", () => {
  const query = { start: 0, end: 1, query: "" };
  const active = start(initial("@", scopeId), "request-old", query);
  expect(active?.fileSearch).toBeDefined();
  const edited = reduce(active, { type: "edit", text: "@\n" });
  const late = result(edited, "request-old");
  expect(late.fileSearch?.items).toBeUndefined();
  expect(choose(late, "request-old")).toMatchObject({ draft: "@\n", fileReferences: [] });
});

test("FILES-P02 迟到的失败回执保留当前草稿与单个引用", () => {
  const files = [{ id: "file-0", path: "docs/文本 0.md" }];
  const pending = reduce(initial("问题 ", scopeId, files), { type: "submit", requestId: "sent" });
  const late = reduce(pending, {
    type: "prompt_result",
    requestId: "stale",
    accepted: false,
    error: "文件已删除",
  });
  expect(late).toMatchObject({
    draft: "问题 ",
    fileReferences: files,
    pendingPrompt: { requestId: "sent" },
  });
  expect(late.promptError).toBeUndefined();
});

test("FILES-P03 问题、文件路径和含反引号的正文完整按序发送", async () => {
  const formatterPath = "../../src/host/vscode/attachments";
  const file = fc.record({
    name: word.map((text) => `文档 ${text.replaceAll("/", "_")}`),
    text: fc
      .array(fc.constantFrom("文", "\r\n", "\n", "`", "    ", "````", "\ufeff", "😀"), {
        maxLength: 32,
      })
      .map((parts) => parts.join("")),
  });
  expect(existsSync(resolve("src/host/vscode/attachments.ts")), "应提供带文件正文的提问").toBe(
    true,
  );
  const { formatFilePrompt } = await vi.importActual<{
    formatFilePrompt(question: string, files: Array<{ path: string; text: string }>): string;
  }>(formatterPath);
  fc.assert(
    fc.property(word, fc.array(file, { minLength: 1, maxLength: 4 }), (words, generated) => {
      const question = `问题 ${words}`;
      const files = generated.map(({ name, text }, i) => ({
        path: `docs/${i}/${name}".txt`,
        text,
      }));
      const prompt = formatFilePrompt(question, files);
      expect(prompt.slice(0, question.length)).toBe(question);
      const lines = prompt.slice(question.length).split("\n");
      let cursor = 0;
      for (const { path, text } of files) {
        const startLine = lines.indexOf(JSON.stringify(path), cursor);
        expect(startLine).toBeGreaterThanOrEqual(cursor);
        const fence = lines[startLine + 1]!;
        expect(fence).toMatch(/^`{3,}$/u);
        expect(text.includes(fence)).toBe(false);
        const endLine = lines.indexOf(fence, startLine + 2);
        expect(endLine).toBeGreaterThan(startLine + 1);
        expect(lines.slice(startLine + 2, endLine).join("\n")).toBe(text);
        cursor = endLine + 1;
      }
    }),
    settings,
  );
});
