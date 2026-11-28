// 编译期用例，检查侧栏消息的必填字段和宿主数据边界。
import type { HostToWebview, WebviewToHost } from "../../src/contracts/sidebar";

const model = { provider: "e2e", id: "fixture" };
const status = {
  phase: "idle" as const,
  permissions: { selected: "confirm" as const, applied: "confirm" as const },
  session: { id: "session-a", name: "会话 A" },
  model,
  thinkingLevel: "low",
  actions: {
    canPrompt: true,
    canStop: false,
    canEnqueue: false,
    canManageSessions: true,
    canChangeSettings: true,
    canOpenPiTerminal: false,
  },
};

export const hostMessages: HostToWebview[] = [
  { type: "snapshot", entries: [{ id: 1, kind: "user", text: "你好" }], status },
  { type: "entry", entry: { id: 1, kind: "user", text: "你好，Pi" } },
  { type: "status", status: { ...status, thinkingLevel: "medium" } },
  { type: "draft", text: "/fixture-command" },
  { type: "prompt_result", requestId: "request-1", accepted: true },
  { type: "reference_scope", scopeId: "files-a" },
  {
    type: "selection_added",
    scopeId: "files-a",
    reference: {
      kind: "selection",
      id: "host-selection",
      path: "src/file.ts",
      startLine: 1,
      endLine: 3,
    },
  },
  {
    type: "file_search_result",
    requestId: "search-1",
    scopeId: "files-a",
    items: [{ kind: "file", id: "host-file", path: "README.md" }],
  },
  {
    type: "settings_result",
    requestId: "request-2",
    sessionId: "session-a",
    ok: true,
    candidates: { sessionId: "session-a", model, models: [model], thinkingLevels: ["off", "low"] },
  },
  {
    type: "settings_result",
    requestId: "request-3",
    sessionId: "session-a",
    ok: false,
    error: "Pi 拒绝了变更",
  },
  // @ts-expect-error 提问回执必须关联原请求。
  { type: "prompt_result", accepted: true },
  // @ts-expect-error 成功结果必须包含带会话信息的候选。
  { type: "settings_result", requestId: "request-4", sessionId: "session-a", ok: true },
  // @ts-expect-error 失败结果必须携带可展示的原因。
  { type: "settings_result", requestId: "request-4", sessionId: "session-a", ok: false },
  // @ts-expect-error 设置回执必须携带发起时的会话，避免旧会话结果覆盖当前页。
  { type: "settings_result", requestId: "request-4", ok: true },
];

export const webviewMessages: WebviewToHost[] = [
  { type: "ready" },
  {
    type: "prompt",
    requestId: "request-1",
    text: "你好",
    referenceIds: ["host-file", "host-selection"],
  },
  { type: "open_reference", id: "host-selection" },
  { type: "search_files", requestId: "search-1", scopeId: "files-a", query: "readme" },
  { type: "read_settings", requestId: "request-2" },
  { type: "set_model", requestId: "request-3", model },
  { type: "set_thinking_level", requestId: "request-4", level: "low" },
  { type: "dialog", id: "pi-dialog-1", value: null },
  // @ts-expect-error 提问必须携带请求 ID。
  { type: "prompt", text: "你好", referenceIds: [] },
  // @ts-expect-error 引用通过宿主标识传递。
  { type: "prompt", requestId: "invalid", text: "你好", referenceIds: [{ path: "/tmp/file" }] },
  // @ts-expect-error 跳转只接受宿主标识。
  { type: "open_reference", id: "unknown", path: "/tmp/file" },
  // @ts-expect-error 设置请求必须携带请求 ID。
  { type: "read_settings" },
];

export const snapshotWithFile: HostToWebview = {
  type: "snapshot",
  entries: [],
  status: {
    ...status,
    session: {
      id: "session-a",
      // @ts-expect-error 持久会话文件路径留在宿主。
      sessionFile: "session-a.jsonl",
    },
  },
};
