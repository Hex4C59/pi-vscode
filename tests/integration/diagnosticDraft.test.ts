// 诊断草稿测试：核对作用域、共享额度、独立移除和提问重试。
import { expect, test } from "vitest";
import type { SidebarDiagnosticReference } from "../../src/contracts/sidebar";
import {
  createSidebarState,
  sidebarReducer,
  type SidebarState,
} from "../../src/webview/sidebarState";

const warning: SidebarDiagnosticReference = {
  kind: "diagnostic",
  id: "first",
  path: "src/a.ts",
  startLine: 1,
  endLine: 2,
  severity: "Warning",
  message: "请检查此表达式",
  codeText: "const x =\n  0;",
};
const error: SidebarDiagnosticReference = { ...warning, id: "second", severity: "Error" };
const file = { kind: "file", id: "file-1", path: "b.ts" } as const;
const initial = createSidebarState("请解释", "host", [file]);
const added = (reference: SidebarDiagnosticReference, scopeId = "host") =>
  ({ type: "diagnostic_added", reference, scopeId, requestId: reference.id }) as const;
function choose(state: SidebarState, reference: SidebarDiagnosticReference) {
  const pending = sidebarReducer(state, {
    type: "diagnostic_start",
    requestId: reference.id,
    scopeId: state.referenceScope,
  });
  return sidebarReducer(pending, added(reference));
}

test("DIAGNOSTIC-DRAFT 同位置的两次引用按添加顺序排列，可按 ID 单独移除", () => {
  const first = choose(initial, warning);
  expect(first?.references).toEqual([file, warning]);
  const both = choose(first, error);
  expect(both.references).toEqual([file, warning, error]);
  const removed = sidebarReducer(both, { type: "remove_reference", id: warning.id });
  expect(removed).toMatchObject({ draft: "请解释", references: [file, error] });
});

test("DIAGNOSTIC-DRAFT 四项共享额度已满时保留所有附件并提示原因", () => {
  const full = createSidebarState("请解释", "host", [
    file,
    warning,
    { kind: "image", id: "image", name: "截图" },
    { kind: "selection", id: "selection", path: "a.ts", startLine: 1, endLine: 1 },
  ]);
  expect(choose(full, error)).toMatchObject({
    draft: full.draft,
    references: full.references,
    promptError: expect.stringMatching(/最多.*4/),
  });
});

test("DIAGNOSTIC-DRAFT 重开后保留本宿主的引用，换宿主后丢弃过期回执", () => {
  const reopened = createSidebarState("请解释", "host", [file, warning]);
  const sameHost = sidebarReducer(reopened, { type: "reference_scope", scopeId: "host" });
  expect(sameHost.references).toEqual([file, warning]);
  const changed = sidebarReducer(sameHost, { type: "reference_scope", scopeId: "new-host" });
  expect(sidebarReducer(changed, added(error))).toMatchObject({ draft: "请解释", references: [] });
});

test("DIAGNOSTIC-DRAFT 文件读取失败保留诊断快照，重试成功清空草稿", () => {
  const withDiagnostic = choose(initial, warning);
  expect(withDiagnostic?.references).toEqual([file, warning]);
  const pending = sidebarReducer(withDiagnostic, { type: "submit", requestId: "first" });
  const failed = sidebarReducer(pending, {
    type: "prompt_result",
    requestId: "first",
    accepted: false,
    error: "无法读取 b.ts",
  });
  expect(failed).toMatchObject({
    draft: "请解释",
    references: [file, warning],
    promptError: "无法读取 b.ts",
  });
  const retry = sidebarReducer(failed, { type: "submit", requestId: "retry" });
  expect(
    sidebarReducer(retry, { type: "prompt_result", requestId: "retry", accepted: true }),
  ).toMatchObject({ draft: "", references: [] });
});
