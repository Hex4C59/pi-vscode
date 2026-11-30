// Pi 适配：把 RPC 命令和事件转换成会话端口使用的数据。
import type {
  RpcCommand,
  RpcExtensionUIRequest,
  SessionEntry,
} from "@earendil-works/pi-coding-agent";
import type {
  AgentCommand,
  AgentConnection,
  AgentEvent,
  AgentHistory,
  AgentHistoryEntry,
  AgentImage,
  AgentModel,
  AgentPort,
  AgentQueue,
  AgentStartupFailure,
  AgentState,
  AgentToolCall,
  AgentUiRequest,
  AssistantMetadata,
  PromptDisposition,
} from "../../session/agentPort";
import type { PiLaunch } from "./piLauncher";
import { PiRpc, type PiEvent } from "./piRpc";
import { parseWritePreview, writeApprovalTitle } from "./writeApprovalProtocol";
import {
  isPermissionMode,
  parseToolApproval,
  toolApprovalTitle,
  toolPermissionsStatusKey,
} from "./toolPermissionsProtocol";

function modelInfo({ id, provider }: AgentModel): AgentModel {
  return { id, provider };
}

type ThinkingLevelArg = Extract<RpcCommand, { type: "set_thinking_level" }>["level"];

/** 把消息内容收成纯文本；本轮不渲染附件，图片留占位。 */
function contentText(content: string | Array<{ type: string; text?: string }>): string {
  if (typeof content === "string") return content;
  return content.map((part) => (part.type === "text" ? (part.text ?? "") : "[图片]")).join("\n");
}

type PiMessage = Extract<SessionEntry, { type: "message" }>["message"];

function messageTime(timestamp: number) {
  return Number.isSafeInteger(timestamp) && timestamp >= 0 && timestamp <= 8_640_000_000_000_000
    ? { timestamp }
    : {};
}

function modelId(value: unknown) {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function assistantMetadata(
  message: Extract<PiMessage, { role: "assistant" }>,
  final: boolean,
): AssistantMetadata {
  const model = modelId(message.responseModel) ?? modelId(message.model);
  // Pi 流式开始时的用量可能只是初始值，最终消息才确认本条用量。
  const totalTokens = final ? message.usage?.totalTokens : undefined;
  return {
    ...messageTime(message.timestamp),
    ...(model !== undefined && { model }),
    ...(totalTokens !== undefined &&
      Number.isSafeInteger(totalTokens) &&
      totalTokens >= 0 && { totalTokens }),
  };
}

function toolDuration(durationMs?: number) {
  return durationMs !== undefined && Number.isFinite(durationMs) && durationMs >= 0
    ? { durationMs }
    : {};
}

function userMessage(message: Extract<PiMessage, { role: "user" }>) {
  return { text: contentText(message.content), ...messageTime(message.timestamp) };
}

function assistantText(message: Extract<PiMessage, { role: "assistant" }>) {
  return message.content
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n");
}

/** 把 Pi 的持久条目缩成会话层能用的最小数据。 */
function historyEntry(entry: SessionEntry): AgentHistoryEntry {
  if (entry.type !== "message") return { type: "other", id: entry.id, parentId: entry.parentId };
  const { message } = entry;
  if (message.role === "user")
    return {
      type: "message",
      id: entry.id,
      parentId: entry.parentId,
      message: { role: "user", ...userMessage(message) },
    };
  if (message.role === "assistant") {
    const tools: AgentToolCall[] = message.content
      .filter((part) => part.type === "toolCall")
      .map((part) => ({
        id: part.id,
        name: part.name,
        input: JSON.stringify(part.arguments, null, 2),
      }));
    return {
      type: "message",
      id: entry.id,
      parentId: entry.parentId,
      message: {
        role: "assistant",
        text: assistantText(message),
        metadata: assistantMetadata(message, true),
        ...(message.stopReason === "error" && message.errorMessage
          ? { error: message.errorMessage }
          : {}),
        tools,
      },
    };
  }
  if (message.role === "toolResult")
    return {
      type: "message",
      id: entry.id,
      parentId: entry.parentId,
      message: {
        role: "tool_result",
        callId: message.toolCallId,
        name: message.toolName,
        output: contentText(message.content),
        isError: message.isError,
        ...toolDuration(message.durationMs),
      },
    };
  return { type: "other", id: entry.id, parentId: entry.parentId };
}

function toolOutput(result: { content: Array<{ type: string; text?: string }> }) {
  return result.content
    .map((part) => (part.type === "text" ? part.text : `[${part.type}]`))
    .join("\n");
}

function uiRequest(request: RpcExtensionUIRequest): AgentUiRequest | undefined {
  const { id, method } = request;
  switch (method) {
    case "select":
      return { id, method, title: request.title, options: request.options };
    case "confirm": {
      if (request.title === toolApprovalTitle) {
        const approval = parseToolApproval(request.message);
        return approval && { id, method: "tool_approval", approval };
      }
      if (request.title !== writeApprovalTitle)
        return { id, method, title: request.title, message: request.message };
      const preview = parseWritePreview(request.message);
      return preview && { id, method: "write_approval", preview };
    }
    case "input":
      return { id, method, title: request.title, placeholder: request.placeholder };
    case "editor":
      return { id, method, title: request.title, prefill: request.prefill };
    case "notify":
      return { id, method, message: request.message, level: request.notifyType };
    case "setStatus":
    case "setWidget":
      return request;
    case "set_editor_text":
      return { id, method, text: request.text };
  }
}

function agentEvent(event: PiEvent): AgentEvent | undefined {
  switch (event.type) {
    case "agent_start":
      return { type: event.type };
    case "agent_settled":
      return { type: event.type, aborted: event.aborted };
    case "queue_update":
      return {
        type: event.type,
        queue: { steering: [...event.steering], followUp: [...event.followUp] },
      };
    case "message_start":
      if (event.message.role === "assistant")
        return { type: "assistant_start", metadata: assistantMetadata(event.message, false) };
      break;
    case "message_update":
      if (event.assistantMessageEvent.type === "text_delta")
        return { type: "assistant_delta", text: event.assistantMessageEvent.delta };
      break;
    case "message_end": {
      const { message } = event;
      if (message.role === "user") return { type: "user_message", ...userMessage(message) };
      if (message.role !== "assistant") break;
      return {
        type: "assistant_end",
        text: assistantText(message),
        error: message.stopReason === "error" ? message.errorMessage : undefined,
        metadata: assistantMetadata(message, true),
      };
    }
    case "tool_execution_start":
      return {
        type: "tool_start",
        callId: event.toolCallId,
        name: event.toolName,
        input: JSON.stringify(event.args, null, 2) ?? "",
      };
    case "tool_execution_update":
      return {
        type: "tool_update",
        callId: event.toolCallId,
        output: toolOutput(event.partialResult),
      };
    case "tool_execution_end":
      return {
        type: "tool_end",
        callId: event.toolCallId,
        output: toolOutput(event.result),
        isError: event.isError,
        ...toolDuration(event.durationMs),
      };
    case "extension_ui_request": {
      const request = uiRequest(event);
      if (request) return { type: event.type, request };
      break;
    }
    case "extension_error":
      return {
        type: event.type,
        error: event.error,
        extensionPath: event.extensionPath,
        event: event.event,
      };
  }
}

/** 用同一套启动参数为每次重连创建新的 Pi 进程。 */
export function createPiAgent(launch: PiLaunch): AgentPort {
  return {
    /** 打开一次连接并订阅 Pi 事件。 */
    open: (onEvent) => new PiConnection(launch, onEvent),
  };
}

/** 每条连接独立记录握手期间的界面请求。 */
class PiConnection implements AgentConnection {
  private readonly rpc: PiRpc;
  private startupUiMethods: Set<string> | undefined = new Set();
  private permissionMode?: AgentState["permissionMode"];

  constructor(
    private readonly launch: PiLaunch,
    private readonly onEvent: (event: AgentEvent) => void,
  ) {
    this.rpc = new PiRpc(
      launch,
      (event) => {
        if (event.type === "extension_ui_request") {
          if (event.method === "setStatus" && event.statusKey === toolPermissionsStatusKey) {
            this.permissionMode = isPermissionMode(event.statusText) ? event.statusText : undefined;
            return;
          }
          this.startupUiMethods?.add(event.method);
        }
        const converted = agentEvent(event);
        if (converted) onEvent(converted);
        else if (
          event.type === "extension_ui_request" &&
          event.method === "confirm" &&
          (event.title === writeApprovalTitle || event.title === toolApprovalTitle)
        ) {
          // 预览无法显示时取消这次确认，避免 Pi 一直等待。
          this.answerDialog(event.id, null);
        }
      },
      (error) => {
        if (error.message.startsWith("Pi 进程退出（")) this.startupFailure("process_exit");
        onEvent({ type: "process_exit", message: String(error) });
      },
    );
  }

  /** 等 Pi 在 30 秒内确认就绪，返回模型和当前会话身份。 */
  async getState(): Promise<AgentState> {
    try {
      const { data } = await this.rpc.request({ type: "get_state" }, 30_000);
      if (this.launch.permissionMode && this.permissionMode !== this.launch.permissionMode)
        throw new Error("Pi 工具权限扩展未就绪或模式不匹配，请检查扩展安装或构建结果。");
      return {
        ...(this.permissionMode ? { permissionMode: this.permissionMode } : {}),
        ...(data.model
          ? { model: modelInfo(data.model), supportsImages: data.model.input.includes("image") }
          : {}),
        thinkingLevel: data.thinkingLevel,
        sessionId: data.sessionId,
        idleWithoutMessages:
          data.messageCount === 0 &&
          data.pendingMessageCount === 0 &&
          data.isStreaming === false &&
          data.isCompacting === false,
        ...(data.sessionFile ? { sessionFile: data.sessionFile } : {}),
        ...(data.sessionName ? { sessionName: data.sessionName } : {}),
      };
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("连接超时：等待 Pi 启动。"))
        this.startupFailure("timeout");
      throw error;
    } finally {
      this.startupUiMethods = undefined;
    }
  }

  /** 读取当前会话的持久条目和活跃叶子。 */
  async getEntries(): Promise<AgentHistory> {
    const { data } = await this.rpc.request({ type: "get_entries" });
    return {
      entries: data.entries.map(historyEntry),
      leafId: data.leafId,
      initialSettingsOnly:
        data.entries.length <= 2 &&
        data.entries.every(
          ({ type, parentId }, index, entries) =>
            (type === "model_change" || type === "thinking_level_change") &&
            parentId === (entries[index - 1]?.id ?? null) &&
            type !== entries[index - 1]?.type,
        ) &&
        (data.entries.at(-1)?.id ?? null) === data.leafId,
    };
  }

  /** 恢复另一条会话文件，保留 Pi 扩展取消的结果。 */
  async switchSession(sessionPath: string): Promise<{ cancelled: boolean }> {
    const { data } = await this.rpc.request({ type: "switch_session", sessionPath });
    return data;
  }

  /** 提交会话名，空名称由调用方先挡掉。 */
  async setSessionName(name: string): Promise<void> {
    await this.rpc.request({ type: "set_session_name", name });
  }

  /** 读取 Pi 发现的命令和侧栏所需的来源字段。 */
  async listCommands(): Promise<AgentCommand[]> {
    const { data } = await this.rpc.request({ type: "get_commands" });
    return data.commands.map(({ name, description, source, sourceInfo }) => {
      const { path, source: location, scope, origin } = sourceInfo;
      return { name, description, source, sourceInfo: { path, source: location, scope, origin } };
    });
  }

  /** 保留 Pi 对提问的接受结果，轮次结束由事件报告。 */
  async submitPrompt(text: string, images?: AgentImage[]): Promise<PromptDisposition> {
    const { data } = await this.rpc.request({ type: "prompt", message: text, images });
    return data.disposition;
  }

  /** 把插话交给 Pi 排队，工具执行完后投递。 */
  async steer(text: string, images?: AgentImage[]): Promise<PromptDisposition> {
    const { data } = await this.rpc.request({ type: "steer", message: text, images });
    return data.disposition;
  }

  /** 把追加消息交给 Pi，本轮没有更多工具和插话再投递。 */
  async followUp(text: string, images?: AgentImage[]): Promise<PromptDisposition> {
    const { data } = await this.rpc.request({ type: "follow_up", message: text, images });
    return data.disposition;
  }

  /** 清空待投递队列，返回 Pi 取出的文本。 */
  async clearQueue(): Promise<AgentQueue> {
    const { data } = await this.rpc.request({ type: "clear_queue" });
    return { steering: data.steering, followUp: data.followUp };
  }

  /** 等待 Pi 确认已处理本轮中止请求。 */
  async stop(): Promise<void> {
    await this.rpc.request({ type: "abort" });
  }

  /** 保留 Pi 扩展取消新会话的结果。 */
  async newSession(): Promise<{ cancelled: boolean }> {
    const { data } = await this.rpc.request({ type: "new_session" });
    return data;
  }

  /** 返回可用模型的 ID 和提供方。 */
  async listModels(): Promise<AgentModel[]> {
    const { data } = await this.rpc.request({ type: "get_available_models" });
    return data.models.map(modelInfo);
  }

  /** 用 ID 和提供方选择模型，返回 Pi 确认的模型。 */
  async setModel({ id, provider }: AgentModel): Promise<AgentModel> {
    const { data } = await this.rpc.request({ type: "set_model", modelId: id, provider });
    return modelInfo(data);
  }

  /** 返回 Pi 针对当前模型列出的档位。 */
  async listThinkingLevels(): Promise<string[]> {
    const { data } = await this.rpc.request({ type: "get_available_thinking_levels" });
    return data.levels;
  }

  /** 提交档位；成功回执不带确认值，生效值由后续 get_state 提供。 */
  async setThinkingLevel(level: string): Promise<void> {
    await this.rpc.request({ type: "set_thinking_level", level: level as ThinkingLevelArg });
  }

  /** 用原请求 ID 直接应答，不等待普通命令结算。 */
  answerDialog(id: string, value: string | boolean | null) {
    const response = { type: "extension_ui_response" as const, id };
    if (value === null) this.rpc.respond({ ...response, cancelled: true });
    else if (typeof value === "boolean") this.rpc.respond({ ...response, confirmed: value });
    else this.rpc.respond({ ...response, value });
  }

  /** 等子进程和输出流都关闭后再交还连接。 */
  dispose(): Promise<void> {
    this.startupUiMethods = undefined;
    this.rpc.dispose();
    return this.rpc.waitForExit();
  }

  private startupFailure(kind: AgentStartupFailure["kind"]) {
    if (!this.startupUiMethods) return;
    const { stderr, uiMethods } = this.rpc.startupDetails();
    this.startupUiMethods = undefined;
    this.onEvent({
      type: "startup_failed",
      failure: { kind, stderr, uiMethods },
    });
  }
}
