// 会话连接契约：用普通数据描述操作和事件，由宿主接入 Pi。

/** 每条受管连接固定使用一种工具权限。 */
export type ToolPermissionMode = "read_only" | "confirm" | "auto";

/** 提供方和模型 ID 共同标识一个模型。 */
export interface AgentModel {
  provider: string;
  id: string;
}

/** 会话握手和状态更新时可用的模型信息。 */
export interface AgentState {
  /** 权限扩展报告的实际模式。 */
  permissionMode?: ToolPermissionMode;
  model?: AgentModel;
  /** 当前模型是否接受图片输入，由 Pi 确认。 */
  supportsImages?: boolean;
  /** Pi 当前生效的推理档位。 */
  thinkingLevel?: string;
  /** Pi 确认空闲，当前消息和待投递消息的数量均为零。 */
  idleWithoutMessages?: boolean;
  /** Pi 确认的当前会话。 */
  sessionId: string;
  /** 会话文件；新建会话尚未写入时可能没有。 */
  sessionFile?: string;
  /** 用户设置的会话名。 */
  sessionName?: string;
}

/** 助手消息里的一次工具调用。 */
export interface AgentToolCall {
  id: string;
  name: string;
  input: string;
}

/** 本次助手回复的毫秒时间戳、模型标识及最终 token 用量。 */
export interface AssistantMetadata {
  timestamp?: number;
  model?: string;
  totalTokens?: number;
}

/** 从 Pi 持久条目里保留的会话记录。 */
export type AgentHistoryMessage =
  | { role: "user"; text: string; timestamp?: number }
  | {
      role: "assistant";
      text: string;
      error?: string;
      tools: AgentToolCall[];
      metadata?: AssistantMetadata;
    }
  | {
      role: "tool_result";
      callId: string;
      name: string;
      output: string;
      isError: boolean;
      durationMs?: number;
    };

/** 保留 id 和 parentId 才能从叶子回溯当前分支。 */
export type AgentHistoryEntry =
  | { type: "message"; id: string; parentId: string | null; message: AgentHistoryMessage }
  | { type: "other"; id: string; parentId: string | null };

/** 一次会话快照的条目和活跃叶子。 */
export interface AgentHistory {
  /** 仅含 Pi 在初次打开会话时写入的模型和推理档位。 */
  initialSettingsOnly?: boolean;
  entries: AgentHistoryEntry[];
  leafId: string | null;
}

/** 命令及其所属资源的来源，由运行时发现并提供。 */
export interface AgentCommand {
  name: string;
  description?: string;
  source: "extension" | "prompt" | "skill";
  sourceInfo: {
    path: string;
    source: string;
    scope: "user" | "project" | "temporary";
    origin: "package" | "top-level";
  };
}

/** 图片字节随提问交给运行时。 */
export interface AgentImage {
  type: "image";
  mimeType: "image/png" | "image/jpeg";
  data: string;
}

/** 宿主在发送前准备的提问正文和图片。 */
export interface PreparedPrompt {
  text: string;
  images?: AgentImage[];
}

/** 提问的接受结果，轮次是否结束由事件单独报告。 */
export type PromptDisposition = "handled" | "started" | "queued";

/** Pi 待投递的插话与追加文本，顺序与提交一致。 */
export interface AgentQueue {
  steering: string[];
  followUp: string[];
}

/** 某次文件审批显示的原文和拟写内容；新文件没有原文。 */
export interface AgentWritePreview {
  callId: string;
  tool: "edit" | "write";
  path: string;
  before: string | null;
  after: string;
  refreshed: boolean;
}

/** 通用工具确认保留调用身份，工具结束后即可清除过期请求。 */
export interface AgentToolApproval {
  callId: string;
  tool: string;
  input: string;
}

/** 会话消费的扩展界面请求，只有对话框需要应答。 */
export type AgentUiRequest = { id: string } & (
  | { method: "write_approval"; preview: AgentWritePreview }
  | { method: "tool_approval"; approval: AgentToolApproval }
  | { method: "select"; title: string; options: string[] }
  | { method: "confirm"; title: string; message: string }
  | { method: "input"; title: string; placeholder?: string }
  | { method: "editor"; title: string; prefill?: string }
  | { method: "notify"; message: string; level?: "info" | "warning" | "error" }
  | { method: "setStatus"; statusKey: string; statusText?: string }
  | {
      method: "setWidget";
      widgetKey: string;
      widgetLines?: string[];
      widgetPlacement?: "aboveEditor" | "belowEditor";
    }
  | { method: "set_editor_text"; text: string }
);

/** 握手失败时保留原因、进程输出和已收到的界面方法。 */
export interface AgentStartupFailure {
  kind: "timeout" | "process_exit";
  stderr: string;
  uiMethods: string[];
}

/** 当前连接交付的会话变化、输出、扩展交互和进程事件。 */
export type AgentEvent =
  | { type: "state"; state: AgentState }
  | { type: "agent_start" }
  | { type: "queue_update"; queue: AgentQueue }
  | { type: "agent_settled"; aborted: boolean }
  | { type: "user_message"; text: string; timestamp?: number }
  | { type: "assistant_start"; metadata: AssistantMetadata }
  | { type: "assistant_delta"; text: string }
  | { type: "assistant_end"; text: string; error?: string; metadata?: AssistantMetadata }
  | { type: "tool_start"; callId: string; name: string; input: string }
  | { type: "tool_update"; callId: string; output: string }
  | { type: "tool_end"; callId: string; output: string; isError: boolean; durationMs?: number }
  | { type: "extension_ui_request"; request: AgentUiRequest }
  | { type: "extension_error"; error: string; extensionPath: string; event?: string }
  | { type: "startup_failed"; failure: AgentStartupFailure }
  | { type: "process_exit"; message: string };

/** 单次连接上的命令与释放操作。 */
export interface AgentConnection {
  /** 等待会话就绪并读取当前状态。 */
  getState(): Promise<AgentState>;

  /** 读取当前会话的持久条目。 */
  getEntries(): Promise<AgentHistory>;

  /** 切换到另一条会话，保留 Pi 扩展的取消结果。 */
  switchSession(sessionPath: string): Promise<{ cancelled: boolean }>;

  /** 修改当前会话的显示名称。 */
  setSessionName(name: string): Promise<void>;

  /** 查询当前会话发现的命令及其来源。 */
  listCommands(): Promise<AgentCommand[]>;

  /** 提交提问并等待运行时报告接受结果。 */
  submitPrompt(text: string, images?: AgentImage[]): Promise<PromptDisposition>;

  /** 在当前轮次里插话，工具执行完后、下一次模型调用前投递。 */
  steer(text: string, images?: AgentImage[]): Promise<PromptDisposition>;

  /** 追加到本轮之后，等没有工具和插话时投递。 */
  followUp(text: string, images?: AgentImage[]): Promise<PromptDisposition>;

  /** 清空尚未投递的队列，返回其中的文本。 */
  clearQueue(): Promise<AgentQueue>;

  /** 请求停止当前轮次并等待确认。 */
  stop(): Promise<void>;

  /** 新建会话并报告切换是否取消。 */
  newSession(): Promise<{ cancelled: boolean }>;

  /** 查询当前可选的模型。 */
  listModels(): Promise<AgentModel[]>;

  /** 选择模型并返回运行时确认的模型。 */
  setModel(model: AgentModel): Promise<AgentModel>;

  /** 查询当前模型可用的推理档位。 */
  listThinkingLevels(): Promise<string[]>;

  /** 设置推理档位；Pi 会把值钳制到模型能力，确认值仍从 getState 读取。 */
  setThinkingLevel(level: string): Promise<void>;

  /** 用原请求 ID 直接发送应答，null 表示取消。 */
  answerDialog(id: string, value: string | boolean | null): void;

  /** 释放连接，子进程退出后完成。 */
  dispose(): Promise<void>;
}

/** 按组装时指定的工作目录和参数创建连接。 */
export interface AgentPort {
  /** 为本次连接注册事件监听并打开连接。 */
  open(onEvent: (event: AgentEvent) => void): AgentConnection;
}
