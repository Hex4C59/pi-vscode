// 页面状态属性测试：生成快照、增量、草稿编辑和乱序回执，验证合并与清理规则。
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import fc from "fast-check";
import { expect, test, vi } from "vitest";
import type {
  HostToWebview,
  SidebarEntry,
  SidebarModel,
  SidebarSettingsCandidates,
  SidebarSnapshot,
  SidebarStatus,
} from "../../src/contracts/sidebar";

const reducerPath = "../../src/webview/sidebarState";
const reducerFile = resolve("src/webview/sidebarState.ts");

type SidebarAction =
  | { type: "edit"; text: string }
  | { type: "submit"; requestId: string }
  | { type: "settings"; requestId: string };

interface SidebarState {
  status: SidebarStatus;
  entries: SidebarEntry[];
  draft: string;
  draftVersion: number;
  pendingPrompt?: { requestId: string; draftVersion: number };
  settingsRequest?: { requestId: string; sessionId: string };
  candidates?: SidebarSettingsCandidates;
  settingsError?: string;
}

interface SidebarStateModule {
  createSidebarState(initialDraft?: string): SidebarState;
  sidebarReducer(state: SidebarState, message: HostToWebview | SidebarAction): SidebarState;
}

/** 先检查公开入口，缺少 reducer 时应明确失败而不是加载时报错。 */
async function reducerModule() {
  expect(existsSync(reducerFile), "应提供独立的页面状态模块").toBe(true);
  return vi.importActual<SidebarStateModule>(reducerPath);
}

const modelA: SidebarModel = { provider: "fixture", id: "a" };
const modelB: SidebarModel = { provider: "fixture", id: "b" };
const levels = ["off", "low", "medium", "high"];

const textEntry = fc.record({
  id: fc.integer({ min: 1, max: 8 }),
  kind: fc.constantFrom("user", "assistant", "notice", "error"),
  text: fc.string({ unit: "grapheme", maxLength: 20 }),
});
const toolEntry = fc.record({
  id: fc.integer({ min: 9, max: 14 }),
  kind: fc.constant("tool"),
  name: fc.constantFrom("read", "edit"),
  input: fc.string({ unit: "grapheme", maxLength: 16 }),
  output: fc.string({ unit: "grapheme", maxLength: 20 }),
  status: fc.constantFrom("running", "done", "error", "stopped"),
});
const entry = fc.oneof(textEntry, toolEntry) as fc.Arbitrary<SidebarEntry>;

/** 快照 ID 唯一，记录类型与 ID 范围都由合法生成器保证。 */
const snapshot = fc
  .record({
    text: fc.uniqueArray(textEntry, { maxLength: 5 }),
    tools: fc.uniqueArray(toolEntry, { maxLength: 3 }),
    model: fc.constantFrom(modelA, modelB),
    sessionId: fc.constantFrom("session-a", "session-b"),
    phase: fc.constantFrom("idle", "running", "working"),
  })
  .map(({ text, tools, model, sessionId, phase }): SidebarSnapshot => {
    const actions = {
      canPrompt: phase === "idle",
      canStop: phase === "running",
      canEnqueue: phase === "running",
      canManageSessions: phase === "idle",
      canChangeSettings: phase === "idle",
      canOpenPiTerminal: false,
    };
    return {
      type: "snapshot",
      entries: [...text, ...tools],
      status: {
        phase,
        permissions: { selected: "confirm", applied: "confirm" },
        session: { id: sessionId },
        model,
        thinkingLevel: "low",
        actions,
      },
    };
  });

const settingsResult = fc.record({
  requestId: fc.constantFrom("settings-1", "settings-2", "unknown"),
  sessionId: fc.constantFrom("session-a", "session-b"),
  candidateSessionId: fc.constantFrom("session-a", "session-b"),
  model: fc.constantFrom(modelA, modelB),
  ok: fc.boolean(),
  error: fc.string({ minLength: 1, maxLength: 16 }),
  models: fc.array(fc.constantFrom(modelA, modelB), { maxLength: 2 }),
  thinkingLevels: fc.array(fc.constantFrom(...levels), { maxLength: 4 }),
});

const messagePlan = fc.record({
  initial: snapshot,
  draft: fc.string({ unit: "grapheme", maxLength: 24 }).map((text) => `草稿${text}`),
  temporary: fc.string({ unit: "grapheme", maxLength: 24 }),
  updates: fc.array(entry, { minLength: 1, maxLength: 8 }),
  result: fc.record({
    requestId: fc.constantFrom("prompt-1", "prompt-2", "unknown"),
    accepted: fc.boolean(),
  }),
});

/** 用独立参考模型计算记录顺序和草稿版本，避免断言跟着实现走。 */
function expectedEntries(current: SidebarEntry[], updates: SidebarEntry[]) {
  const next = current.map((item) => ({ ...item }));
  for (const update of updates) {
    const index = next.findIndex((item) => item.id === update.id);
    if (index === -1) next.push({ ...update });
    else next[index] = { ...update };
  }
  return next;
}

test("SIDEBAR-P01 记录按 ID 合并，只有未编辑的当前提交才清空草稿", async () => {
  const seed = process.env.FC_SEED;
  const path = process.env.FC_PATH;
  const { createSidebarState, sidebarReducer } = await reducerModule();
  fc.assert(
    fc.property(messagePlan, (plan) => {
      let state = createSidebarState(plan.draft);
      state = sidebarReducer(state, plan.initial);
      expect(state.entries).toEqual(plan.initial.entries);
      const startingVersion = state.draftVersion;

      state = sidebarReducer(state, { type: "edit", text: plan.temporary });
      expect(state.draft).toBe(plan.temporary);
      expect(state.draftVersion).toBeGreaterThan(startingVersion);

      state = sidebarReducer(state, { type: "edit", text: plan.draft });
      const editedVersion = state.draftVersion;
      expect(editedVersion).toBeGreaterThan(startingVersion);
      state = sidebarReducer(state, { type: "submit", requestId: "prompt-1" });
      expect(state.pendingPrompt).toEqual({ requestId: "prompt-1", draftVersion: editedVersion });

      const updates = [...plan.updates, ...plan.updates];
      for (const update of updates) state = sidebarReducer(state, { type: "entry", entry: update });
      expect(state.entries).toEqual(expectedEntries(plan.initial.entries, updates));

      const beforeResult = state.draftVersion;
      state = sidebarReducer(state, {
        type: "prompt_result",
        requestId: plan.result.requestId,
        accepted: plan.result.accepted,
      });
      const shouldClear =
        plan.result.requestId === "prompt-1" &&
        plan.result.accepted &&
        beforeResult === editedVersion;
      expect(state.draft).toBe(shouldClear ? "" : plan.draft);
      if (plan.result.requestId === "prompt-1") expect(state.pendingPrompt).toBeUndefined();
      else
        expect(state.pendingPrompt).toEqual({ requestId: "prompt-1", draftVersion: editedVersion });

      state = sidebarReducer(state, { type: "edit", text: plan.temporary });
      const afterEdit = state.draftVersion;
      state = sidebarReducer(state, { type: "edit", text: plan.temporary });
      expect(state.draftVersion, "相同文本的后续编辑也推进版本").toBeGreaterThan(afterEdit);
      state = sidebarReducer(state, { type: "edit", text: plan.draft });
      state = sidebarReducer(state, { type: "submit", requestId: "prompt-2" });
      state = sidebarReducer(state, {
        type: "prompt_result",
        requestId: "prompt-1",
        accepted: true,
      });
      expect(state.draft).toBe(plan.draft);
      state = sidebarReducer(state, {
        type: "prompt_result",
        requestId: "prompt-2",
        accepted: false,
      });
      expect(state.draft).toBe(plan.draft);
    }),
    {
      numRuns: 300,
      seed: seed === undefined ? undefined : Number(seed),
      path,
      endOnFailure: path !== undefined,
    },
  );
});

test("SIDEBAR-P01 候选只属于当前请求、会话和模型", async () => {
  const seed = process.env.FC_SEED;
  const path = process.env.FC_PATH;
  const { createSidebarState, sidebarReducer } = await reducerModule();
  fc.assert(
    fc.property(snapshot, settingsResult, (initial, result) => {
      let state = createSidebarState("草稿");
      state = sidebarReducer(state, initial);
      state = sidebarReducer(state, { type: "settings", requestId: "settings-1" });
      expect(state.settingsRequest).toEqual({
        requestId: "settings-1",
        sessionId: initial.status.session!.id,
      });

      const candidates: SidebarSettingsCandidates = {
        sessionId: result.candidateSessionId,
        model: result.model,
        models: result.models,
        thinkingLevels: result.thinkingLevels,
      };
      const reply: HostToWebview = result.ok
        ? {
            type: "settings_result",
            requestId: result.requestId,
            sessionId: result.sessionId,
            ok: true,
            candidates,
          }
        : {
            type: "settings_result",
            requestId: result.requestId,
            sessionId: result.sessionId,
            ok: false,
            error: result.error,
          };
      state = sidebarReducer(state, reply);
      const currentModel = state.status.model;
      // 设置成功会换模型，匹配只看请求 ID 和会话，不看模型是否仍相同。
      const matches =
        result.ok &&
        result.requestId === "settings-1" &&
        result.sessionId === initial.status.session!.id &&
        result.candidateSessionId === initial.status.session!.id;
      if (matches) {
        expect(state.candidates).toEqual(candidates);
        expect(state.settingsRequest).toBeUndefined();
      } else if (
        !result.ok &&
        result.requestId === "settings-1" &&
        result.sessionId === initial.status.session!.id
      ) {
        expect(state.candidates).toBeUndefined();
        expect(state.settingsRequest).toBeUndefined();
        expect(state.settingsError).toBe(result.error);
      } else {
        expect(state.candidates).toBeUndefined();
        expect(state.settingsRequest).toEqual({
          requestId: "settings-1",
          sessionId: initial.status.session!.id,
        });
      }

      const nextSnapshot: SidebarSnapshot = {
        ...initial,
        status: {
          ...initial.status,
          session: { id: initial.status.session!.id === "session-a" ? "session-b" : "session-a" },
          model: currentModel?.id === "a" ? modelB : modelA,
        },
      };
      // 先建立一份确实属于当前请求、会话和模型的候选，再改变上下文。
      state = sidebarReducer(state, { type: "settings", requestId: "settings-current" });
      const currentSessionId = state.status.session!.id;
      const currentModelValue = state.status.model!;
      const currentCandidates: SidebarSettingsCandidates = {
        sessionId: currentSessionId,
        model: currentModelValue,
        models: [currentModelValue],
        thinkingLevels: ["off"],
      };
      state = sidebarReducer(state, {
        type: "settings_result",
        requestId: "settings-current",
        sessionId: currentSessionId,
        ok: true,
        candidates: currentCandidates,
      });
      expect(state.candidates).toEqual(currentCandidates);
      state = sidebarReducer(state, nextSnapshot);
      expect(state.candidates, "会话或模型变化后旧候选失效").toBeUndefined();
      state = sidebarReducer(state, reply);
      expect(state.candidates, "旧会话回执不能成为新会话候选").toBeUndefined();
    }),
    {
      numRuns: 300,
      seed: seed === undefined ? undefined : Number(seed),
      path,
      endOnFailure: path !== undefined,
    },
  );
});

test("SIDEBAR-P01 设置成功后新模型成为确认值，候选按请求登记匹配", async () => {
  const { createSidebarState, sidebarReducer } = await reducerModule();
  const initial: SidebarSnapshot = {
    type: "snapshot",
    entries: [],
    status: {
      phase: "idle",
      permissions: { selected: "confirm", applied: "confirm" },
      session: { id: "session-a", name: "会话甲" },
      model: modelA,
      thinkingLevel: "off",
      actions: {
        canPrompt: true,
        canStop: false,
        canEnqueue: false,
        canManageSessions: true,
        canChangeSettings: true,
        canOpenPiTerminal: false,
      },
    },
  };
  let state = createSidebarState("");
  state = sidebarReducer(state, initial);
  state = sidebarReducer(state, { type: "settings", requestId: "settings-1" });
  expect(state.settingsRequest).toEqual({ requestId: "settings-1", sessionId: "session-a" });

  const next: SidebarSettingsCandidates = {
    sessionId: "session-a",
    model: modelB,
    models: [modelA, modelB],
    thinkingLevels: ["off", "high"],
  };
  // 关键时序：状态先换成新模型，回执仍属于请求时的 modelA。
  state = sidebarReducer(state, { type: "status", status: { ...initial.status, model: modelB } });
  state = sidebarReducer(state, {
    type: "settings_result",
    requestId: "settings-1",
    sessionId: "session-a",
    ok: true,
    candidates: next,
  });
  expect(state.candidates).toEqual(next);
  expect(state.settingsRequest).toBeUndefined();
});
