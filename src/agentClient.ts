// 会话：把连接状态、聊天内容和工具输出整理给侧栏。
import type { ChatEntry, ChatStatus, Dialog, HostToWebview } from "./protocol";
import type {
  AgentCommand,
  AgentConnection,
  AgentEvent,
  AgentModel,
  AgentPort,
  AgentUiRequest,
  PromptDisposition,
} from "./session/agentPort";

type ToolEntry = Extract<ChatEntry, { kind: "tool" }>;
type TextEntry = Exclude<ChatEntry, ToolEntry>;
const outputLimit = 12_000;

function preview(text: string) {
  return text.length > outputLimit ? `${text.slice(0, outputLimit)}\n…（已截断）` : text;
}

/** 一个窗口保留一段 Pi 会话，侧栏重新加载时从这里恢复。 */
export class AgentClient {
  private connection?: AgentConnection;
  private exiting = Promise.resolve();
  private readonly entries: ChatEntry[] = [];
  private readonly tools = new Map<string, ToolEntry>();
  private readonly dialogs = new Map<string, Dialog>();
  private assistant?: TextEntry;
  private acceptingPrompt?: Promise<PromptDisposition>;
  private nextId = 0;
  private activeRun = false;
  private runError?: string;
  private readonly status: ChatStatus;

  constructor(
    private readonly port: AgentPort | undefined,
    workspace: string | undefined,
    private readonly emit: (msg: HostToWebview) => void,
  ) {
    this.status = {
      phase: "offline",
      workspace,
      message: workspace ? "尚未连接 Pi" : "请先打开一个工作区文件夹。",
    };
  }

  /** 把宿主保留的记录发给刚加载的侧栏。 */
  snapshot() {
    this.emit({ type: "snapshot", entries: this.entries, status: this.currentStatus() });
  }

  /** 等连接就绪后再允许发送消息。 */
  async start() {
    if (!this.port || this.connection) return;
    this.status.startupDiagnostic = undefined;
    this.setPhase("starting");
    const connection = this.port.open((event) => {
      if (this.connection === connection) this.onEvent(connection, event);
    });
    this.connection = connection;
    try {
      const { model } = await connection.getState();
      if (this.connection !== connection) return;
      this.status.model = model && `${model.provider}/${model.id}`;
      if (this.entries.length)
        this.addText("notice", "Pi 已重新连接，接下来的消息会使用新的会话上下文。");
      this.setPhase(this.activeRun ? "running" : "idle");
    } catch (error) {
      this.disconnect(connection, String(error));
    }
  }

  /** 提交提问，并等 Pi 确认收下后让侧栏清空草稿。 */
  async prompt(text: string) {
    const connection = this.connection;
    if (!connection || this.acceptingPrompt || this.status.phase !== "idle" || !text.trim()) {
      this.emit({ type: "prompt_result", accepted: false });
      return;
    }
    this.setPhase("running");
    this.addText("user", text);
    const acceptance = connection.submitPrompt(text);
    this.acceptingPrompt = acceptance;
    try {
      const disposition = await acceptance;
      if (this.connection !== connection) return;
      this.emit({ type: "prompt_result", accepted: true });
      if (disposition === "handled" && !this.activeRun && !this.isStopping()) {
        this.setPhase("idle");
      }
    } catch (error) {
      if (this.connection !== connection) return;
      this.emit({ type: "prompt_result", accepted: false });
      if (this.isStopping()) return;
      this.commandFailed(connection, error);
    } finally {
      if (this.acceptingPrompt === acceptance) this.acceptingPrompt = undefined;
    }
  }

  /** 关闭本轮弹窗，等待 Pi 停止生成和执行工具。 */
  async stop() {
    const connection = this.connection;
    if (!connection || this.status.phase !== "running") return;
    this.setPhase("stopping");
    for (const id of this.dialogs.keys()) this.answerDialog(id, null);
    try {
      // 等 Pi 收下提问，期间侧栏可能已断开这条连接。
      await this.acceptingPrompt?.catch(() => undefined);
      if (this.connection !== connection) return;
      await connection.stop();
      if (this.connection !== connection) return;
      this.finishRun(true);
      this.addText("notice", "已停止。");
      this.setPhase("idle");
    } catch (error) {
      this.commandFailed(connection, error);
    }
  }

  /** Pi 确认重置上下文后才清空侧栏记录。 */
  async newSession() {
    await this.whileIdle(async (connection) => {
      const { cancelled } = await connection.newSession();
      if (cancelled || this.connection !== connection) return;
      this.entries.length = 0;
      this.snapshot();
    });
  }

  /** 模型选择只显示 Pi 当前能使用的模型。 */
  async pickModel(pick: (models: AgentModel[]) => Promise<AgentModel | undefined>) {
    await this.whileIdle(async (connection) => {
      const models = await connection.listModels();
      if (this.connection !== connection) return;
      if (!models.length) {
        this.addText(
          "notice",
          "Pi 没有可用模型。请在终端运行 pi 并用 /login 登录，或给 VS Code 的进程配置模型 API 密钥，然后重新载入窗口。",
        );
        return;
      }
      const model = await pick(models);
      if (!model || this.connection !== connection) return;
      const { provider, id } = await connection.setModel(model);
      if (this.connection === connection) this.status.model = `${provider}/${id}`;
    });
  }

  /** 命令选择只列出 Pi 判为扩展来源的命令，选中后把调用写进草稿。 */
  async pickCommand(pick: (commands: AgentCommand[]) => Promise<AgentCommand | undefined>) {
    await this.whileIdle(async (connection) => {
      const commands = (await connection.listCommands()).filter(
        ({ source }) => source === "extension",
      );
      if (this.connection !== connection) return;
      if (!commands.length) {
        this.addText("notice", "Pi 没有发现可用的扩展命令。");
        return;
      }
      const command = await pick(commands);
      if (!command || this.connection !== connection) return;
      this.emit({ type: "draft", text: `/${command.name}` });
    });
  }

  /** 只回应仍然有效的 Pi 弹窗，避免侧栏重新加载后发出重复响应。 */
  answerDialog(id: string, value: string | boolean | null) {
    const dialog = this.dialogs.get(id);
    if (!dialog || !this.connection) return;
    this.dialogs.delete(id);
    const valid =
      dialog.method === "confirm" ? typeof value === "boolean" : typeof value === "string";
    this.connection.answerDialog(id, valid ? value : null);
    this.publishStatus();
  }

  /** 先断开会话对旧连接的引用，再让子进程退出。 */
  dispose() {
    const connection = this.connection;
    if (!connection) return;
    this.connection = undefined;
    this.acceptingPrompt = undefined;
    this.dialogs.clear();
    this.status.model = undefined;
    this.exiting = Promise.all([this.exiting, connection.dispose()]).then(() => undefined);
    this.finishRun(false);
  }

  /** 等待已释放的连接全部退出，以便接手工作目录。 */
  waitForExit(): Promise<void> {
    return this.exiting;
  }

  private async whileIdle(action: (connection: AgentConnection) => Promise<void>) {
    const connection = this.connection;
    if (!connection || this.status.phase !== "idle") return;
    this.setPhase("working");
    try {
      await action(connection);
      if (this.connection === connection) this.setPhase(this.activeRun ? "running" : "idle");
    } catch (error) {
      this.commandFailed(connection, error);
    }
  }

  private currentStatus(): ChatStatus {
    return { ...this.status, dialog: this.dialogs.values().next().value };
  }

  private isStopping() {
    return this.status.phase === "stopping";
  }

  private publishStatus() {
    this.emit({ type: "status", status: this.currentStatus() });
  }

  private setPhase(phase: ChatStatus["phase"], message?: string) {
    this.status.phase = phase;
    this.status.message = message;
    this.publishStatus();
  }

  private disconnect(connection: AgentConnection, message: string) {
    if (this.connection !== connection) return;
    const awaitingAcceptance = this.acceptingPrompt !== undefined;
    this.dispose();
    this.setPhase("offline", preview(message));
    if (awaitingAcceptance) this.emit({ type: "prompt_result", accepted: false });
  }

  private commandFailed(connection: AgentConnection, error: unknown) {
    if (this.connection !== connection) return;
    this.addText("error", preview(String(error)));
    this.setPhase(this.activeRun ? "running" : "idle");
  }

  private addText(kind: TextEntry["kind"], text: string) {
    const entry = { id: ++this.nextId, kind, text };
    this.entries.push(entry);
    this.emit({ type: "entry", entry });
    return entry;
  }

  private finishRun(aborted: boolean) {
    this.activeRun = false;
    this.assistant = undefined;
    for (const tool of this.tools.values()) {
      tool.status = aborted ? "stopped" : "error";
      this.emit({ type: "entry", entry: tool });
    }
    this.tools.clear();
    if (this.runError && !aborted) this.addText("error", preview(this.runError));
    this.runError = undefined;
  }

  private handleDialog(event: AgentUiRequest) {
    switch (event.method) {
      case "select":
      case "confirm":
      case "input":
      case "editor":
        this.dialogs.set(event.id, event);
        if (this.isStopping()) this.answerDialog(event.id, null);
        else this.publishStatus();
        break;
      case "notify":
        this.addText(event.level === "error" ? "error" : "notice", event.message);
        break;
      case "set_editor_text":
        this.emit({ type: "draft", text: event.text });
        break;
    }
  }

  private onEvent(connection: AgentConnection, event: AgentEvent) {
    switch (event.type) {
      case "state": {
        const { model } = event.state;
        this.status.model = model && `${model.provider}/${model.id}`;
        this.publishStatus();
        break;
      }
      case "startup_failed":
        this.status.startupDiagnostic = event.failure;
        break;
      case "process_exit":
        this.disconnect(connection, event.message);
        break;
      case "agent_start":
        this.activeRun = true;
        this.runError = undefined;
        if (this.status.phase === "idle") this.setPhase("running");
        break;
      case "assistant_delta":
        this.assistant ??= this.addText("assistant", "");
        this.assistant.text += event.text;
        this.emit({ type: "entry", entry: this.assistant });
        break;
      case "assistant_end":
        if (this.assistant) {
          this.assistant.text = event.text;
          this.emit({ type: "entry", entry: this.assistant });
          this.assistant = undefined;
        } else if (event.text) this.addText("assistant", event.text);
        this.runError = event.error;
        break;
      case "tool_start": {
        const entry: ToolEntry = {
          id: ++this.nextId,
          kind: "tool",
          name: event.name,
          input: preview(event.input),
          output: "",
          status: "running",
        };
        this.tools.set(event.callId, entry);
        this.entries.push(entry);
        this.emit({ type: "entry", entry });
        break;
      }
      case "tool_update":
      case "tool_end": {
        const entry = this.tools.get(event.callId);
        if (!entry) break;
        entry.output = preview(event.output);
        if (event.type === "tool_end") {
          entry.status = event.isError ? "error" : "done";
          this.tools.delete(event.callId);
        }
        this.emit({ type: "entry", entry });
        break;
      }
      case "agent_settled":
        this.finishRun(event.aborted || this.isStopping());
        if (!this.isStopping()) {
          if (event.aborted) this.addText("notice", "已停止。");
          if (this.status.phase === "running") this.setPhase("idle");
        }
        break;
      case "extension_ui_request":
        this.handleDialog(event.request);
        break;
      case "extension_error":
        // 来源写进条目，同一条文本出错时能看出是哪个扩展的哪个事件。
        this.addText(
          "error",
          preview(
            `${event.error}\n来源：${event.extensionPath}${event.event ? ` · ${event.event}` : ""}`,
          ),
        );
        break;
    }
  }
}
