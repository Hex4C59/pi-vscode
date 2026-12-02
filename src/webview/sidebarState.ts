// 页面状态：保护草稿、引用、输入候选和设置的异步结果。
import { t } from "../shared/i18n";
import {
  type HostToWebview,
  type SidebarCommand,
  type SidebarEntry,
  type SidebarFileReference,
  type SidebarReference,
  type SidebarSettingsCandidates,
  type SidebarStatus,
} from "../contracts/sidebar";
import { maxReferences } from "../shared/reference";
import {
  completeCommand,
  getCommandQuery,
  sameCommandQuery,
  type CommandQuery,
} from "./commandQuery";
import {
  getFileReferenceQuery,
  sameFileReferenceQuery,
  type FileReferenceQuery,
} from "./fileReferenceQuery";

export type FileSearch = {
  requestId: string;
  scopeId: string;
  draftVersion: number;
  query: FileReferenceQuery;
  items?: SidebarFileReference[];
  error?: string;
};

export type CommandSearch = {
  requestId: string;
  sessionId: string;
  draftVersion: number;
  query: CommandQuery;
  items?: SidebarCommand[];
  error?: string;
};

/** 页面的本地动作，与宿主消息一起交给 reducer 处理。 */
export type SidebarAction =
  | { type: "edit"; text: string }
  | { type: "submit"; requestId: string }
  | { type: "file_search"; requestId: string; scopeId: string; query: FileReferenceQuery }
  | { type: "command_search"; requestId: string; sessionId: string; query: CommandQuery }
  | { type: "close_candidates" }
  | { type: "choose_file"; requestId: string; id: string }
  | { type: "choose_command"; requestId: string; name: string }
  | { type: "remove_reference"; id: string }
  | { type: "diagnostic_start"; requestId: string; scopeId: string }
  | { type: "paste_image_start"; requestId: string; scopeId: string }
  | { type: "paste_image_error"; error: string }
  | { type: "settings"; requestId: string };

/** 侧栏的一份页面状态；所有字段都是不可变值。 */
export interface SidebarState {
  awaitingSnapshot: boolean;
  status: SidebarStatus;
  entries: SidebarEntry[];
  draft: string;
  /** 文字和引用共用版本，回执到达前改回原值也算编辑。 */
  draftVersion: number;
  /** 已填入的命令可直接提交，继续编辑才重新查找。 */
  commandPrefilled: boolean;
  referenceScope: string;
  references: SidebarReference[];
  /** 图片预览只存在页面内存，重开页面后按引用标识重新取。 */
  imagePreviews: Record<string, string>;
  fileSearch?: FileSearch;
  commandSearch?: CommandSearch;
  pendingPrompt?: { requestId: string; draftVersion: number };
  pendingDiagnostic?: { requestId: string; scopeId: string };
  pendingPastedImage?: { requestId: string; scopeId: string };
  promptError?: string;
  settingsRequest?: { requestId: string; sessionId: string };
  candidates?: SidebarSettingsCandidates;
  settingsError?: string;
}

const offlineStatus: SidebarStatus = {
  phase: "offline",
  actions: {
    canPrompt: false,
    canStop: false,
    canEnqueue: false,
    canManageSessions: false,
    canChangeSettings: false,
    canOpenPiTerminal: false,
  },
};

/** 新建页面状态，沿用保存的草稿与引用，等宿主确认引用的有效期。 */
export function createSidebarState(
  draft = "",
  referenceScope = "",
  references: SidebarReference[] = [],
): SidebarState {
  return {
    awaitingSnapshot: true,
    status: offlineStatus,
    entries: [],
    draft,
    draftVersion: 0,
    commandPrefilled: false,
    referenceScope,
    references,
    imagePreviews: {},
  };
}

const referenceLimitError = t("一次最多添加 {0} 项引用。", maxReferences);

function editDraft(
  state: SidebarState,
  draft: string,
  references = state.references,
): SidebarState {
  return {
    ...state,
    draft,
    references,
    draftVersion: state.draftVersion + 1,
    fileSearch: undefined,
    commandSearch: undefined,
    promptError: undefined,
  };
}

function addReference(state: SidebarState, reference: SidebarReference) {
  if (state.references.some(({ id }) => id === reference.id)) return state;
  const previous =
    reference.kind === "image" ? state.references.findIndex(({ kind }) => kind === "image") : -1;
  if (previous === -1 && state.references.length >= maxReferences) {
    return { ...state, promptError: referenceLimitError };
  }
  const references = state.references.slice();
  let imagePreviews = state.imagePreviews;
  if (previous === -1) references.push(reference);
  else {
    const replaced = references[previous];
    references[previous] = reference;
    // 换图后旧缩略图没有用处，立即释放，避免连续粘贴占用内存。
    if (replaced.kind === "image" && replaced.id !== reference.id && imagePreviews[replaced.id]) {
      imagePreviews = { ...imagePreviews };
      delete imagePreviews[replaced.id];
    }
  }
  return { ...editDraft(state, state.draft, references), imagePreviews };
}

function activeCommandSearch(state: SidebarState, status: SidebarStatus) {
  if (status.actions.canPrompt && status.session?.id === state.commandSearch?.sessionId)
    return state.commandSearch;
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
        awaitingSnapshot: false,
        status: message.status,
        entries: message.entries,
        commandSearch: activeCommandSearch(state, message.status),
        ...(contextChanged
          ? { candidates: undefined, settingsError: undefined, settingsRequest: undefined }
          : {}),
      };
    }
    case "status":
      return {
        ...state,
        status: message.status,
        commandSearch: activeCommandSearch(state, message.status),
      };
    case "entry": {
      const index = state.entries.findIndex((entry) => entry.id === message.entry.id);
      if (index === -1) return { ...state, entries: [...state.entries, message.entry] };
      const entries = state.entries.slice();
      entries[index] = message.entry;
      return { ...state, entries };
    }
    case "draft":
      return { ...editDraft(state, message.text), commandPrefilled: true };
    case "draft_append": {
      // 停止时取回的队列文字接在用户当前文字后面，不动引用。
      const draft = state.draft.trim() ? `${state.draft}\n\n${message.text}` : message.text;
      return editDraft(state, draft);
    }
    case "reference_scope":
      if (message.scopeId === state.referenceScope) return state;
      return {
        ...editDraft(state, state.draft, []),
        referenceScope: message.scopeId,
        imagePreviews: {},
        pendingDiagnostic: undefined,
        pendingPastedImage: undefined,
      };
    case "diagnostic_start": {
      const { requestId, scopeId } = message;
      if (!scopeId || scopeId !== state.referenceScope || state.pendingDiagnostic) return state;
      // 先前提问的成功回执不能清空正在添加诊断的草稿。
      return {
        ...state,
        draftVersion: state.draftVersion + 1,
        fileSearch: undefined,
        commandSearch: undefined,
        pendingDiagnostic: { requestId, scopeId },
      };
    }
    case "diagnostic_added":
    case "diagnostic_settled": {
      const pending = state.pendingDiagnostic;
      if (
        !pending ||
        message.scopeId !== pending.scopeId ||
        message.requestId !== pending.requestId
      )
        return state;
      const settled = { ...state, pendingDiagnostic: undefined };
      if (message.type === "diagnostic_added") return addReference(settled, message.reference);
      return message.error ? { ...settled, promptError: message.error } : settled;
    }
    case "selection_added":
    case "image_added":
      if (!message.scopeId || message.scopeId !== state.referenceScope) return state;
      return addReference(state, message.reference);
    case "paste_image_start": {
      const { requestId, scopeId } = message;
      if (!scopeId || scopeId !== state.referenceScope || state.pendingPastedImage) return state;
      // 等待截图时，先前提问的回执不能再清空这份草稿。
      return { ...editDraft(state, state.draft), pendingPastedImage: { requestId, scopeId } };
    }
    case "paste_image_result": {
      const pending = state.pendingPastedImage;
      if (pending?.scopeId !== message.scopeId || pending.requestId !== message.requestId)
        return state;
      const settled = { ...state, pendingPastedImage: undefined };
      return message.ok
        ? addReference(settled, message.reference)
        : { ...settled, promptError: message.error };
    }
    case "paste_image_error":
      return { ...state, promptError: message.error };
    case "image_preview_result": {
      // 已经移除的引用不再接收迟到的预览。
      if (!message.preview) return state;
      if (!state.references.some(({ id }) => id === message.id)) return state;
      return {
        ...state,
        imagePreviews: { ...state.imagePreviews, [message.id]: message.preview },
      };
    }
    case "file_search": {
      const { scopeId, requestId, query } = message;
      if (!scopeId || scopeId !== state.referenceScope) return state;
      const atCaret = getFileReferenceQuery(state.draft, query.end, query.end);
      if (!sameFileReferenceQuery(atCaret, query)) return state;
      return {
        ...state,
        commandSearch: undefined,
        fileSearch: { scopeId, requestId, query, draftVersion: state.draftVersion },
      };
    }
    case "command_search": {
      const { sessionId, requestId, query } = message;
      if (
        state.commandPrefilled ||
        state.pendingPrompt ||
        !state.status.actions.canPrompt ||
        state.status.session?.id !== sessionId
      )
        return state;
      if (!sameCommandQuery(getCommandQuery(state.draft, query.caret, query.caret), query))
        return state;
      return {
        ...state,
        fileSearch: undefined,
        commandSearch: { sessionId, requestId, query, draftVersion: state.draftVersion },
      };
    }
    case "close_candidates":
      return state.fileSearch || state.commandSearch
        ? { ...state, fileSearch: undefined, commandSearch: undefined }
        : state;
    case "file_search_result": {
      const search = state.fileSearch;
      if (
        !search ||
        search.requestId !== message.requestId ||
        search.scopeId !== message.scopeId ||
        search.draftVersion !== state.draftVersion
      )
        return state;
      return { ...state, fileSearch: { ...search, items: message.items, error: message.error } };
    }
    case "command_search_result": {
      const search = state.commandSearch;
      if (
        !search ||
        search.requestId !== message.requestId ||
        search.sessionId !== message.sessionId ||
        search.draftVersion !== state.draftVersion
      )
        return state;
      return { ...state, commandSearch: { ...search, items: message.items, error: message.error } };
    }
    case "choose_command": {
      const search = state.commandSearch;
      if (
        search?.requestId !== message.requestId ||
        search.draftVersion !== state.draftVersion ||
        !search.items?.some(({ name }) => name === message.name)
      )
        return state;
      return {
        ...editDraft(state, completeCommand(state.draft, search.query, message.name)),
        commandPrefilled: true,
      };
    }
    case "choose_file": {
      const search = state.fileSearch;
      if (search?.requestId !== message.requestId || search.draftVersion !== state.draftVersion)
        return state;
      const reference = search.items?.find(({ id }) => id === message.id);
      if (!reference) return state;
      const existing = state.references.some(({ id }) => id === reference.id);
      if (!existing && state.references.length >= maxReferences) {
        return { ...state, promptError: referenceLimitError };
      }
      const { start, end } = search.query;
      return editDraft(
        state,
        state.draft.slice(0, start) + state.draft.slice(end),
        existing ? state.references : [...state.references, reference],
      );
    }
    case "remove_reference": {
      const references = state.references.filter(({ id }) => id !== message.id);
      if (references.length === state.references.length) return state;
      const imagePreviews = { ...state.imagePreviews };
      delete imagePreviews[message.id];
      return { ...editDraft(state, state.draft, references), imagePreviews };
    }
    case "prompt_result": {
      const pending = state.pendingPrompt;
      if (!pending || pending.requestId !== message.requestId) return state;
      if (!message.accepted) {
        return { ...state, pendingPrompt: undefined, promptError: message.error };
      }
      const next =
        state.draftVersion === pending.draftVersion
          ? { ...editDraft(state, "", []), imagePreviews: {} }
          : state;
      return { ...next, pendingPrompt: undefined };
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
    case "interface_language":
    case "copy_code_result":
    case "plugins_applied":
    case "plugins_result":
      // 设置页和代码按钮各自接收本页面的回执。
      return state;
    case "edit":
      return { ...editDraft(state, message.text), commandPrefilled: false };
    case "submit":
      if (state.pendingPastedImage || state.pendingDiagnostic) return state;
      return {
        ...state,
        fileSearch: undefined,
        commandSearch: undefined,
        pendingPrompt: { requestId: message.requestId, draftVersion: state.draftVersion },
        promptError: undefined,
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
