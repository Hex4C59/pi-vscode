// 命令补全属性：生成光标、参数和乱序回执，检查当前查询与草稿编辑。
import fc from "fast-check";
import { expect, test } from "vitest";
import type { SidebarFileReference, SidebarStatus } from "../../src/contracts/sidebar";
import { getCommandQuery as at } from "../../src/webview/commandQuery";
import {
  createSidebarState,
  sidebarReducer as reduce,
  type SidebarState,
} from "../../src/webview/sidebarState";
const status: SidebarStatus = {
  phase: "idle",
  permissions: { selected: "confirm", applied: "confirm" },
  session: { id: "session-a" },
  actions: {
    canPrompt: true,
    canStop: false,
    canEnqueue: false,
    canManageSessions: true,
    canChangeSettings: true,
    canOpenPiTerminal: false,
  },
};
const item = { name: "fixture-complete", description: "补全参数", scope: "项目" };
const reference: SidebarFileReference = { kind: "file", id: "file-a", path: "文本.txt" };
const word = fc
  .array(fc.constantFrom("a", "Z", "文", "😀", "é", "-", "_"), { maxLength: 10 })
  .map((chars) => chars.join(""));
const args = fc
  .tuple(fc.constantFrom("", " ", "\t", "\n", "  "), word)
  .map(([space, tail]) => (space ? space + tail : ""));
const settings = {
  numRuns: 300,
  seed: process.env.FC_SEED === undefined ? undefined : Number(process.env.FC_SEED),
  path: process.env.FC_PATH,
  endOnFailure: process.env.FC_PATH !== undefined,
};

test("COMMAND-P01 只选择当前会话和版本的候选，替换命令名并保留参数", () => {
  fc.assert(
    fc.property(
      word,
      word,
      args,
      fc.constantFrom("edit", "close", "session", "busy", "caret"),
      fc.boolean(),
      (prefix, tail, suffix, change, oldFirst) => {
        const draft = `/${prefix}${tail}${suffix}`;
        const query = {
          caret: prefix.length + 1,
          end: 1 + prefix.length + tail.length,
          query: prefix,
        };
        const state = reduce(createSidebarState(draft, "scope-a", [reference]), {
          type: "status",
          status,
        });
        const start = (current: SidebarState, requestId: string, range = query) =>
          reduce(current, {
            type: "command_search",
            requestId,
            sessionId: "session-a",
            query: range,
          });
        const result = (
          current: SidebarState,
          requestId: string,
          sessionId = "session-a",
          items = [item],
        ) => reduce(current, { type: "command_search_result", requestId, sessionId, items });
        const choose = (current: SidebarState, requestId: string, name = item.name) =>
          reduce(current, { type: "choose_command", requestId, name });
        const active = start(state, "old");
        expect(active, "应登记当前命令查询").toMatchObject({
          commandSearch: { requestId: "old", query },
        });

        let moved = active;
        if (change === "edit") moved = reduce(active, { type: "edit", text: `${draft}\n` });
        if (change === "close") moved = reduce(active, { type: "close_candidates" });
        if (change === "session")
          moved = reduce(active, {
            type: "status",
            status: { ...status, session: { id: "session-b" } },
          });
        if (change === "busy")
          moved = reduce(active, {
            type: "status",
            status: {
              ...status,
              phase: "working",
              actions: { ...status.actions, canPrompt: false },
            },
          });
        if (change === "caret") moved = start(active, "moved", { ...query, caret: 1, query: "" });
        const late = result(moved, "old");
        expect(late.commandSearch?.items).toBeUndefined();
        expect(choose(late, "old").draft).toBe(change === "edit" ? `${draft}\n` : draft);

        const current = start(active, "current");
        const wrong = result(current, "current", "session-b");
        expect(wrong.commandSearch?.items).toBeUndefined();
        const obsolete = { ...item, name: "obsolete" };
        const deliverOld = (s: SidebarState) => result(s, "old", "session-a", [obsolete]);
        const deliverNew = (s: SidebarState) => result(s, "current");
        const visible = oldFirst
          ? deliverNew(deliverOld(current))
          : deliverOld(deliverNew(current));
        expect(visible.commandSearch?.items).toEqual([item]);
        expect(choose(visible, "current", obsolete.name)).toBe(visible);
        const chosen = choose(visible, "current");
        expect(chosen.draft).toBe(`/${item.name}${suffix}`);
        expect(chosen.references).toEqual([reference]);
        expect(chosen.commandSearch).toBeUndefined();
        expect(chosen.pendingPrompt).toBeUndefined();

        const command = `/${item.name}`;
        const completedQuery = { caret: command.length, end: command.length, query: item.name };
        expect(start(chosen, "completed", completedQuery)).toBe(chosen);
        const prefilled = reduce(active, { type: "draft", text: command });
        expect(start(prefilled, "prefilled", completedQuery)).toBe(prefilled);
        const edited = reduce(prefilled, { type: "edit", text: draft });
        expect(start(edited, "edited").commandSearch?.query).toEqual(query);
      },
    ),
    settings,
  );
});

test("COMMAND-P02 只有草稿开头命令名内的单点光标产生查询", () => {
  fc.assert(
    fc.property(
      word,
      word,
      fc.constantFrom(" ", "\t", "\n"),
      word,
      (prefix, rest, space, suffix) => {
        const command = `/${prefix}${rest}`;
        const draft = `${command}${space}${suffix}`;
        const caret = 1 + prefix.length;
        expect(at(draft, caret, caret)).toEqual({ caret, end: command.length, query: prefix });
        expect(at(draft, caret - 1, caret)).toBeUndefined();
        expect(at(draft, command.length + 1, command.length + 1)).toBeUndefined();
        expect(at(`前缀 ${draft}`, caret + 3, caret + 3)).toBeUndefined();
      },
    ),
    settings,
  );
});
