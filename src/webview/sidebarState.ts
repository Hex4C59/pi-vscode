// 页面状态：把宿主消息合并成快照、草稿版本和设置候选，供 React 侧栏渲染。
import type {
  HostToWebview,
  SidebarEntry,
  SidebarSettingsCandidates,
  SidebarStatus,
} from "../contracts/sidebar";

/** 页面的本地动作，与宿主消息一起交给 reducer 处理。 */
export type SidebarAction =
  | { type: "edit"; text: string }
  | { type: "submit"; requestId: string }
  | { type: "settings"; requestId: string };

/** 侧栏的一份页面状态；所有字段都是不可变值。 */
export interface SidebarState {
  status: SidebarStatus;
  entries: SidebarEntry[];
  draft: string;
  /** 每次草稿编辑 +1，用来判断回执到达前草稿有没有被改过。 */
  draftVersion: number;
  pendingPrompt?: { requestId: string; draftVersion: number };
  settingsRequest?: { requestId: string; sessionId: string };
  candidates?: SidebarSettingsCandidates;
  settingsError?: string;
}

const offlineStatus: SidebarStatus = {
  phase: "offline",
  actions: {
    canPrompt: false,
    canStop: false,
    canManageSessions: false,
    canChangeSettings: false,
    canOpenPiTerminal: false,
  },
};

/** 新建页面状态；重开侧栏时用保存的草稿恢复。 */
export function createSidebarState(initialDraft = ""): SidebarState {
  return { status: offlineStatus, entries: [], draft: initialDraft, draftVersion: 0 };
}

/** 判断候选是否仍属于当前请求、会话和模型。 */
function settingsReplyMatches(
  state: SidebarState,
  message: Extract<HostToWebview, { type: "settings_result" }>,
) {
  const request = state.settingsRequest;
  if (!request || message.requestId !== request.requestId) return false;
  if (message.sessionId !== request.sessionId) return false;
  if (message.sessionId !== state.status.session?.id) return false;
  // 请求 ID 与会话都不变即可接受；成功设置本来就会换模型和档位。
  return !message.ok || message.candidates.sessionId === request.sessionId;
}

/** 处理宿主消息和本地动作；返回新对象，不修改传入状态。 */
export function sidebarReducer(
  state: SidebarState,
  message: HostToWebview | SidebarAction,
): SidebarState {
  switch (message.type) {
    case "snapshot": {
      const contextChanged =
        message.status.session?.id !== state.status.session?.id ||
        message.status.model?.provider !== state.status.model?.provider ||
        message.status.model?.id !== state.status.model?.id;
      return {
        ...state,
        status: message.status,
        entries: message.entries,
        ...(contextChanged
          ? { candidates: undefined, settingsError: undefined, settingsRequest: undefined }
          : {}),
      };
    }
    case "status":
      return { ...state, status: message.status };
    case "entry": {
      const index = state.entries.findIndex((entry) => entry.id === message.entry.id);
      if (index === -1) return { ...state, entries: [...state.entries, message.entry] };
      const entries = state.entries.slice();
      entries[index] = message.entry;
      return { ...state, entries };
    }
    case "draft":
      return {
        ...state,
        draft:
          message.append && state.draft.trim() ? `${state.draft}\n\n${message.text}` : message.text,
        draftVersion: state.draftVersion + 1,
      };
    case "prompt_result": {
      const pending = state.pendingPrompt;
      if (!pending || pending.requestId !== message.requestId) return state;
      if (!message.accepted) {
        return {
          ...state,
          pendingPrompt: undefined,
        };
      }
      const edited = state.draftVersion !== pending.draftVersion;
      return {
        ...state,
        draft: edited ? state.draft : "",
        pendingPrompt: undefined,
      };
    }
    case "settings_result": {
      if (!settingsReplyMatches(state, message)) {
        // 同一请求的失败结果只清除等待状态，旧会话和旧模型的迟到结果不动当前候选。
        if (
          !message.ok &&
          state.settingsRequest?.requestId === message.requestId &&
          message.sessionId === state.settingsRequest.sessionId
        )
          return { ...state, settingsRequest: undefined, settingsError: message.error };
        return state;
      }
      if (!message.ok) {
        // 失败时保留上一次候选，用户能直接在原值上重试。
        return {
          ...state,
          settingsRequest: undefined,
          settingsError: message.error,
        };
      }
      return {
        ...state,
        settingsRequest: undefined,
        candidates: message.candidates,
        settingsError: undefined,
      };
    }
    case "edit":
      return { ...state, draft: message.text, draftVersion: state.draftVersion + 1 };
    case "submit":
      return {
        ...state,
        pendingPrompt: { requestId: message.requestId, draftVersion: state.draftVersion },
      };
    case "settings":
      return {
        ...state,
        settingsRequest: {
          requestId: message.requestId,
          sessionId: state.status.session?.id ?? "",
        },
        settingsError: undefined,
      };
  }
}
