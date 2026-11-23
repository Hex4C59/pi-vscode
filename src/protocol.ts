// 消息格式：只把侧栏需要的状态和内容送进 webview。
export type ChatEntry =
  | { id: number; kind: "user" | "assistant" | "notice" | "error"; text: string }
  | {
      id: number;
      kind: "tool";
      name: string;
      input: string;
      output: string;
      status: "running" | "done" | "error" | "stopped";
    };

export type Dialog = { id: string; title: string } & (
  | { method: "select"; options: string[] }
  | { method: "confirm"; message: string }
  | { method: "input"; placeholder?: string }
  | { method: "editor"; prefill?: string }
);

/** 侧栏展示的握手失败原因、近期 stderr 和已收到的扩展界面方法。 */
export interface StartupDiagnostic {
  kind: "timeout" | "process_exit";
  stderr: string;
  uiMethods: string[];
}

export interface ChatStatus {
  phase: "offline" | "starting" | "idle" | "running" | "stopping" | "working";
  workspace?: string;
  model?: string;
  session?: { id: string; name?: string };
  message?: string;
  dialog?: Dialog;
  startupDiagnostic?: StartupDiagnostic;
  canOpenPiTerminal?: boolean;
}

export type HostToWebview =
  | { type: "snapshot"; entries: ChatEntry[]; status: ChatStatus }
  | { type: "status"; status: ChatStatus }
  | { type: "entry"; entry: ChatEntry }
  | { type: "draft"; text: string; append?: boolean }
  | { type: "prompt_result"; accepted: boolean };

export type WebviewToHost =
  | {
      type:
        | "ready"
        | "connect"
        | "stop"
        | "new_session"
        | "pick_session"
        | "rename_session"
        | "pick_model"
        | "pick_command"
        | "attach_selection"
        | "open_pi_terminal";
    }
  | { type: "prompt"; text: string }
  | { type: "dialog"; id: string; value: string | boolean | null };
