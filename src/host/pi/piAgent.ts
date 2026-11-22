// Pi 适配：把 RPC 命令和事件转换成会话端口使用的数据。
import type { RpcExtensionUIRequest } from "@earendil-works/pi-coding-agent";
import type {
  AgentCommand,
  AgentConnection,
  AgentEvent,
  AgentModel,
  AgentPort,
  AgentStartupFailure,
  AgentState,
  AgentUiRequest,
  PromptDisposition,
} from "../../session/agentPort";
import type { PiLaunch } from "./piLauncher";
import { PiRpc, type PiEvent } from "./piRpc";

function modelInfo({ id, provider }: AgentModel): AgentModel {
  return { id, provider };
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
    case "confirm":
      return { id, method, title: request.title, message: request.message };
    case "input":
      return { id, method, title: request.title, placeholder: request.placeholder };
    case "editor":
      return { id, method, title: request.title, prefill: request.prefill };
    case "notify":
      return { id, method, message: request.message, level: request.notifyType };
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
    case "message_update":
      if (event.assistantMessageEvent.type === "text_delta")
        return { type: "assistant_delta", text: event.assistantMessageEvent.delta };
      break;
    case "message_end": {
      if (event.message.role !== "assistant") break;
      const { content, stopReason, errorMessage } = event.message;
      return {
        type: "assistant_end",
        text: content
          .filter((part) => part.type === "text")
          .map((part) => part.text)
          .join("\n"),
        error: stopReason === "error" ? errorMessage : undefined,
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

  constructor(
    launch: PiLaunch,
    private readonly onEvent: (event: AgentEvent) => void,
  ) {
    this.rpc = new PiRpc(
      launch,
      (event) => {
        if (event.type === "extension_ui_request") this.startupUiMethods?.add(event.method);
        const converted = agentEvent(event);
        if (converted) onEvent(converted);
      },
      (error) => {
        if (error.message.startsWith("Pi 进程退出（")) this.startupFailure("process_exit");
        onEvent({ type: "process_exit", message: String(error) });
      },
    );
  }

  /** 等 Pi 在 30 秒内确认就绪，只返回会话所需的模型标识。 */
  async getState(): Promise<AgentState> {
    try {
      const { data } = await this.rpc.request({ type: "get_state" }, 30_000);
      return data.model ? { model: modelInfo(data.model) } : {};
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("连接超时：等待 Pi 启动。"))
        this.startupFailure("timeout");
      throw error;
    } finally {
      this.startupUiMethods = undefined;
    }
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
  async submitPrompt(text: string): Promise<PromptDisposition> {
    const { data } = await this.rpc.request({ type: "prompt", message: text });
    return data.disposition;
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
