// 诊断等待属性：点击和提问竞争时，只接受当前作用域中该次选择的结算。
import fc from "fast-check";
import { expect, test } from "vitest";
import { createSidebarState, sidebarReducer } from "../../src/webview/sidebarState";

const noise = fc.constantFrom(
  "double",
  "submit",
  "wrong-host",
  "wrong-request",
  "edit",
  "old-prompt",
);
const snapshot = {
  kind: "diagnostic",
  id: "issued",
  path: "a.ts",
  startLine: 1,
  endLine: 1,
  severity: "Hint",
  message: "提示",
  codeText: "  x",
} as const;

test("DIAGNOSTIC-PENDING 迟到回执、编辑和重复操作不越过当前选择", () => {
  fc.assert(
    fc.property(
      fc.string(),
      fc.array(noise, { maxLength: 24 }),
      fc.boolean(),
      fc.constantFrom("success", "cancel", "failure"),
      (text, events, changeScope, outcome) => {
        let draft = `问题${text}`;
        const file = { kind: "file", id: "file", path: "file.txt" } as const;
        let state = createSidebarState(draft, "host", [file]);
        state = sidebarReducer(state, { type: "submit", requestId: "old-prompt" });
        const ticket = { requestId: "pick", scopeId: "host" };
        state = sidebarReducer(state, { type: "diagnostic_start", ...ticket });
        expect(state?.pendingDiagnostic).toEqual(ticket);
        const success = { type: "diagnostic_added", ...ticket, reference: snapshot } as const;
        const cancel = { type: "diagnostic_settled", ...ticket } as const;
        for (const action of events) {
          if (action === "edit") {
            draft += "续";
            state = sidebarReducer(state, { type: "edit", text: draft });
          } else if (action === "old-prompt") {
            state = sidebarReducer(state, {
              type: "prompt_result",
              requestId: "old-prompt",
              accepted: true,
            });
          } else if (action === "submit") {
            expect(sidebarReducer(state, { type: "submit", requestId: "early" })).toBe(state);
          } else if (action === "double") {
            expect(
              sidebarReducer(state, { type: "diagnostic_start", ...ticket, requestId: "again" }),
            ).toBe(state);
          } else {
            const stale =
              action === "wrong-host" ? { scopeId: "other" } : { requestId: "previous" };
            expect(sidebarReducer(state, { ...success, ...stale })).toBe(state);
            expect(sidebarReducer(state, { ...cancel, ...stale, error: "过期" })).toBe(state);
          }
          expect(state).toMatchObject({ draft, references: [file], pendingDiagnostic: ticket });
        }
        if (changeScope) {
          state = sidebarReducer(state, { type: "reference_scope", scopeId: "next-host" });
          expect(state.pendingDiagnostic).toBeUndefined();
          state = sidebarReducer(state, {
            type: "diagnostic_start",
            ...ticket,
            scopeId: "next-host",
          });
          expect(sidebarReducer(state, success)).toBe(state);
          expect(sidebarReducer(state, cancel)).toBe(state);
        }
        const scopeId = state.referenceScope;
        state = sidebarReducer(
          state,
          outcome === "success"
            ? { ...success, scopeId }
            : { ...cancel, scopeId, ...(outcome === "failure" ? { error: "选择失败" } : {}) },
        );
        expect(state.pendingDiagnostic).toBeUndefined();
        expect(state.draft).toBe(draft);
        expect(state.references).toEqual([
          ...(changeScope ? [] : [file]),
          ...(outcome === "success" ? [snapshot] : []),
        ]);
        expect(state.promptError).toBe(outcome === "failure" ? "选择失败" : undefined);
        expect(
          sidebarReducer(state, { type: "submit", requestId: "retry" }).pendingPrompt?.requestId,
        ).toBe("retry");
      },
    ),
    {
      numRuns: 300,
      seed: process.env.FC_SEED === undefined ? undefined : Number(process.env.FC_SEED),
      path: process.env.FC_PATH,
    },
  );
});
