// 侧栏页面契约，描述宿主和 Webview 之间传递的普通数据。
export type SidebarEntry =
  | { id: number; kind: "user"; text: string; timestamp?: number }
  | {
      id: number;
      kind: "assistant";
      text: string;
      timestamp?: number;
      model?: string;
      totalTokens?: number;
    }
  | { id: number; kind: "notice" | "error"; text: string }
  | {
      id: number;
      kind: "tool";
      name: string;
      input: string;
      output: string;
      status: "running" | "done" | "error" | "stopped";
      durationMs?: number;
    };

export type SidebarPermissionMode = "read_only" | "confirm" | "auto";

export type SidebarDialog = { id: string; title: string } & (
  | { method: "write_approval"; tool: "edit" | "write"; path: string; refreshed: boolean }
  | { method: "tool_approval"; tool: string; input: string }
  | { method: "select"; options: string[] }
  | { method: "confirm"; message: string }
  | { method: "input"; placeholder?: string }
  | { method: "editor"; prefill?: string }
);

export interface SidebarStartupDiagnostic {
  kind: "timeout" | "process_exit";
  stderr: string;
  uiMethods: string[];
}

export interface SidebarSession {
  id: string;
  name?: string;
}

export interface SidebarModel {
  provider: string;
  id: string;
}

export interface PluginDisplay {
  statuses: Array<{ key: string; text: string }>;
  widgets: Array<{ key: string; lines: string[]; placement: "aboveEditor" | "belowEditor" }>;
}

export interface SidebarStatus {
  /** 正在等待 Pi 确认的新建操作；用于从相应操作返回。 */
  pendingNewSessionId?: number;
  pluginDisplay?: PluginDisplay;
  pluginsPending?: boolean;
  phase: "offline" | "starting" | "idle" | "running" | "stopping" | "working";
  workspace?: string;
  session?: SidebarSession;
  model?: SidebarModel;
  thinkingLevel?: string;
  permissions: { selected: SidebarPermissionMode; applied?: SidebarPermissionMode };
  message?: string;
  dialog?: SidebarDialog;
  /** Pi 当前待投递的队列；空队列时省略。 */
  queue?: { steering: string[]; followUp: string[] };
  startupDiagnostic?: SidebarStartupDiagnostic;
  actions: {
    canPrompt: boolean;
    canStop: boolean;
    /** 运行中可以插话或追加。 */
    canEnqueue: boolean;
    canManageSessions: boolean;
    canChangeSettings: boolean;
    canOpenPiTerminal: boolean;
  };
}

export interface SidebarSnapshot {
  type: "snapshot";
  entries: SidebarEntry[];
  status: SidebarStatus;
}

/** 候选只适用于这里的会话和模型，生效值以 status 为准。 */
export interface SidebarSettingsCandidates {
  sessionId: string;
  model?: SidebarModel;
  models: SidebarModel[];
  thinkingLevels: string[];
}

export type SidebarPluginScope = "user" | "project";

/** 设置页展示的 Pi 包配置，不携带设置文件中的其他字段。 */
export interface SidebarPluginPackage {
  source: string;
  scope: SidebarPluginScope;
  filtered: boolean;
  installedPath?: string;
}

/** Pi 插件设置的一次完整快照。 */
export interface SidebarPluginsSnapshot {
  workspaceAvailable: boolean;
  packages: SidebarPluginPackage[];
}

export const maxReferences = 4;
export const maxImageBytes = 5 * 1024 * 1024;

export interface SidebarFileReference {
  kind: "file";
  id: string;
  path: string;
}

export interface SidebarSelectionReference {
  kind: "selection";
  id: string;
  path: string;
  startLine: number;
  endLine: number;
}

export const diagnosticLabels = {
  Error: "错误",
  Warning: "警告",
  Information: "信息",
  Hint: "提示",
} as const;
export type DiagnosticSeverity = keyof typeof diagnosticLabels;

export interface SidebarDiagnosticReference {
  kind: "diagnostic";
  id: string;
  path: string;
  startLine: number;
  endLine: number;
  severity: DiagnosticSeverity;
  message: string;
  codeText: string;
}

export interface SidebarImageReference {
  kind: "image";
  id: string;
  name: string;
}

export type SidebarReference =
  | SidebarFileReference
  | SidebarSelectionReference
  | SidebarDiagnosticReference
  | SidebarImageReference;

/** 提问与引用列表使用相同的相对路径、行号和文件名标签。 */
export function referenceLabel(reference: SidebarReference) {
  if (reference.kind === "image") return reference.name;
  if (reference.kind === "file") return reference.path;
  const { path, startLine, endLine } = reference;
  const location =
    startLine === endLine ? `${path}:${startLine}` : `${path}:${startLine}-${endLine}`;
  return reference.kind === "diagnostic"
    ? `${location} · ${diagnosticLabels[reference.severity]}`
    : location;
}

export interface SidebarCommand {
  name: string;
  description?: string;
  scope: string;
}

export type HostToWebview =
  | SidebarSnapshot
  | { type: "status"; status: SidebarStatus }
  | { type: "entry"; entry: SidebarEntry }
  | { type: "draft"; text: string }
  /** 把取回的队列文字接在当前草稿后，保留引用。 */
  | { type: "draft_append"; text: string }
  | { type: "prompt_result"; requestId: string; accepted: boolean; error?: string }
  | { type: "copy_code_result"; requestId: string; ok: boolean }
  | { type: "reference_scope"; scopeId: string }
  | { type: "selection_added"; scopeId: string; reference: SidebarSelectionReference }
  | {
      type: "diagnostic_added";
      requestId: string;
      scopeId: string;
      reference: SidebarDiagnosticReference;
    }
  | { type: "diagnostic_settled"; requestId: string; scopeId: string; error?: string }
  | { type: "image_added"; scopeId: string; reference: SidebarImageReference }
  | ({ type: "paste_image_result"; requestId: string; scopeId: string } & (
      { ok: true; reference: SidebarImageReference } | { ok: false; error: string }
    ))
  /** 图片预览；成功时是页面可直接显示的 data URL。 */
  | { type: "image_preview_result"; id: string; preview?: string; error?: string }
  | ({ type: "file_search_result"; requestId: string; scopeId: string } & (
      { items: SidebarFileReference[]; error?: never } | { error: string; items?: never }
    ))
  | ({ type: "command_search_result"; requestId: string; sessionId: string } & (
      { items: SidebarCommand[]; error?: never } | { error: string; items?: never }
    ))
  | ({ type: "settings_result"; requestId: string; sessionId: string } & (
      { ok: true; candidates: SidebarSettingsCandidates } | { ok: false; error: string }
    ))
  | ({ type: "plugins_applied"; requestId: string } & (
      { ok: true; commands: string[] } | { ok: false; error: string }
    ))
  | ({ type: "plugins_result"; requestId: string } & (
      { ok: true; plugins: SidebarPluginsSnapshot } | { ok: false; error: string }
    ));

export type WebviewToHost =
  | { type: "new_session"; reuseEmpty?: boolean }
  | {
      type:
        | "ready"
        | "connect"
        | "stop"
        | "pick_session"
        | "pick_command"
        | "attach_selection"
        | "attach_image"
        | "open_pi_terminal";
    }
  | {
      type: "prompt";
      requestId: string;
      text: string;
      referenceIds: string[];
      mode?: "steer" | "follow_up";
    }
  | {
      type: "paste_image";
      requestId: string;
      scopeId: string;
      bytes: ArrayBuffer;
      retainedImageId?: string;
    }
  /** 仅响应当前正在等待的新建操作。 */
  | { type: "return_to_session"; creationId: number }
  | { type: "rename_session"; sessionId: string; name: string }
  /** 把引用交给工作台的图片预览。 */
  | { type: "image_preview"; id: string }
  | { type: "attach_diagnostic"; requestId: string; scopeId: string }
  | { type: "search_files"; requestId: string; scopeId: string; query: string }
  | { type: "search_commands"; requestId: string; sessionId: string; query: string }
  | { type: "open_workspace_file"; path: string }
  | { type: "copy_code"; requestId: string; text: string }
  | { type: "open_reference"; id: string }
  | { type: "dialog"; id: string; value: string | boolean | null }
  | { type: "open_write_preview"; id: string }
  | { type: "read_settings"; requestId: string }
  | { type: "set_model"; requestId: string; model: SidebarModel }
  | { type: "set_permission_mode"; mode: SidebarPermissionMode }
  | { type: "set_thinking_level"; requestId: string; level: string }
  | { type: "apply_plugins"; requestId: string }
  | { type: "read_plugins"; requestId: string }
  | {
      type: "install_plugin";
      requestId: string;
      source: string;
      scope: SidebarPluginScope;
    }
  | {
      type: "remove_plugin";
      requestId: string;
      source: string;
      scope: SidebarPluginScope;
    }
  | { type: "update_plugins"; requestId: string };
