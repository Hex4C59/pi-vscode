// 会话：把一次 Pi 连接、会话身份、轮次和侧栏记录整理在一起。
import type {
  AgentCommand,
  AgentConnection,
  AgentEvent,
  AgentModel,
  AgentPort,
  AgentStartupFailure,
  AgentUiRequest,
  PromptDisposition,
} from "./agentPort";
import type { SessionHistory, SessionSummary, SessionTarget } from "./sessionHistory";
import { Transcript, type TranscriptEntry } from "./transcript";

export type SessionDialog = { id: string; title: string } & (
  | { method: "select"; options: string[] }
  | { method: "confirm"; message: string }
  | { method: "input"; placeholder?: string }
  | { method: "editor"; prefill?: string }
);

export interface SessionStatus {
  phase: "offline" | "starting" | "idle" | "running" | "stopping" | "working";
  workspace?: string;
  model?: string;
  session?: { id: string; name?: string };
  message?: string;
  dialog?: SessionDialog;
  startupDiagnostic?: AgentStartupFailure;
}

export type SessionUpdate =
  | { type: "snapshot"; entries: TranscriptEntry[]; status: SessionStatus }
  | { type: "status"; status: SessionStatus }
  | { type: "entry"; entry: TranscriptEntry }
  | { type: "draft"; text: string; append?: boolean }
  | { type: "prompt_result"; accepted: boolean };

export interface ChatSessionOptions {
  workspace?: { name: string; path: string };
  history?: SessionHistory;
  initialTarget: SessionTarget;
  openPort?: (target: SessionTarget) => AgentPort;
  remember: (target: SessionTarget) => void;
  /** 判断文件是否已经落盘；没有实现时按文件目标处理。 */
  fileExists?: (path: string) => boolean;
}

/** 一个窗口保留一段 Pi 会话，侧栏重新加载时从这里恢复。 */
export class ChatSession {
  private connection?: AgentConnection;
  private exiting = Promise.resolve();
  private readonly transcript = new Transcript();
  private readonly dialogs = new Map<string, SessionDialog>();
  private acceptingPrompt?: Promise<PromptDisposition>;
  private activeRun = false;
  private target: SessionTarget;
  private sessionFile?: string;
  private readonly status: SessionStatus;
  private readonly listeners = new Set<(update: SessionUpdate) => void>();

  constructor(private readonly options: ChatSessionOptions) {
    this.target = options.initialTarget;
    this.status = {
      phase: "offline",
      workspace: options.workspace?.name,
      message: options.workspace ? "尚未连接 Pi" : "请先打开一个工作区文件夹。",
    };
  }

  /** 把宿主保留的记录发给刚加载的侧栏。 */
  snapshot() {
    this.publishSnapshot();
  }

  /** 订阅会话更新，返回解绑函数。 */
  subscribe(listener: (update: SessionUpdate) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** 等连接就绪后再允许发送消息，并恢复 Pi 的当前历史。 */
  async connect() {
    if (!this.options.openPort || this.connection) return;
    this.status.startupDiagnostic = undefined;
    this.setPhase("starting");
    const requested = this.target;
    const port = this.options.openPort(this.target);
    const connection = port.open((event) => {
      if (this.connection === connection) this.onEvent(connection, event);
    });
    this.connection = connection;
    try {
      const state = await connection.getState();
      if (this.connection !== connection) return;
      const history = await connection.getEntries();
      if (this.connection !== connection) return;
      this.applyState(state);
      this.transcript.replace(history);
      if (requested.kind === "file" && requested.path !== state.sessionFile)
        this.transcript.append("notice", "原会话文件不可用，已接续 Pi 最近的可读会话。");
      this.status.phase = this.activeRun ? "running" : "idle";
      this.status.message = undefined;
      this.publishSnapshot();
    } catch (error) {
      this.disconnect(connection, String(error));
    }
  }

  /** 提交提问，并等 Pi 确认收下后让侧栏清空草稿。 */
  async submitPrompt(text: string) {
    const connection = this.connection;
    if (!connection || this.acceptingPrompt || this.status.phase !== "idle" || !text.trim()) {
      this.emit({ type: "prompt_result", accepted: false });
      return;
    }
    this.setPhase("running");
    this.emitEntry(this.transcript.append("user", text));
    const acceptance = connection.submitPrompt(text);
    this.acceptingPrompt = acceptance;
    try {
      const disposition = await acceptance;
      if (this.connection !== connection) return;
      this.emit({ type: "prompt_result", accepted: true });
      if (disposition === "handled" && !this.activeRun && !this.isStopping()) {
        await this.refreshAfterHandled(connection);
        if (this.connection !== connection) return;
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
      for (const entry of this.transcript.finishRun(true)) this.emitEntry(entry);
      this.emitEntry(this.transcript.append("notice", "已停止。"));
      this.refreshTarget();
      this.setPhase("idle");
    } catch (error) {
      this.commandFailed(connection, error);
    }
  }

  /** 新建会话并同步 Pi 确认的新身份与历史。 */
  async newSession() {
    await this.whileIdle(async (connection) => {
      const { cancelled } = await connection.newSession();
      if (cancelled || this.connection !== connection) return;
      await this.syncSession(connection);
    });
  }

  /** 选择一条已保存会话并在空闲时切换。 */
  async pickSession(pick: (sessions: SessionSummary[]) => Promise<SessionSummary | undefined>) {
    await this.whileIdle(async (connection) => {
      const sessions = (await this.options.history?.list()) ?? [];
      if (this.connection !== connection) return;
      const chosen = await pick(sessions);
      if (!chosen || this.connection !== connection) return;
      await this.switchWith(connection, chosen.path, chosen.id);
    });
  }

  /** 按文件路径切换会话，供测试和后续工作台入口复用。 */
  async switchTo(sessionPath: string, sessionId?: string) {
    await this.whileIdle(async (connection) => {
      await this.switchWith(connection, sessionPath, sessionId);
    });
  }

  /** 让用户输入并提交当前会话名称；取消或空白不发 RPC。 */
  async renameSession(ask: (current: string | undefined) => Promise<string | undefined>) {
    await this.whileIdle(async (connection) => {
      const name = await ask(this.status.session?.name);
      if (name === undefined || this.connection !== connection) return;
      const trimmed = name.trim();
      if (!trimmed) return;
      await connection.setSessionName(trimmed);
      if (this.connection !== connection) return;
      const state = await connection.getState();
      if (this.connection !== connection) return;
      this.applyState(state);
      this.publishStatus();
    });
  }

  /** 模型选择只显示 Pi 当前能使用的模型。 */
  async pickModel(pick: (models: AgentModel[]) => Promise<AgentModel | undefined>) {
    await this.whileIdle(async (connection) => {
      const models = await connection.listModels();
      if (this.connection !== connection) return;
      if (!models.length) {
        this.emitEntry(
          this.transcript.append(
            "notice",
            "Pi 没有可用模型。请在终端运行 pi 并用 /login 登录，或给 VS Code 的进程配置模型 API 密钥，然后重新载入窗口。",
          ),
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
        this.emitEntry(this.transcript.append("notice", "Pi 没有发现可用的扩展命令。"));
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
    for (const entry of this.transcript.finishRun(false)) this.emitEntry(entry);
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

  /** 命令结算后同步扩展命令可能改过的会话身份和历史。 */
  private async refreshAfterHandled(connection: AgentConnection) {
    const state = await connection.getState();
    if (this.connection !== connection) return;
    if (state.sessionId !== this.status.session?.id) {
      const history = await connection.getEntries();
      if (this.connection !== connection) return;
      this.applyState(state);
      this.transcript.replace(history);
      this.publishSnapshot();
      return;
    }
    if (state.sessionName !== this.status.session?.name) {
      this.applyState(state);
      this.publishStatus();
    }
  }

  private async syncSession(connection: AgentConnection) {
    const state = await connection.getState();
    if (this.connection !== connection) return;
    const history = await connection.getEntries();
    if (this.connection !== connection) return;
    this.applyState(state);
    this.transcript.replace(history);
    this.publishSnapshot();
  }

  private async switchWith(connection: AgentConnection, path: string, id?: string) {
    if (this.target.kind === "file" && this.target.path === path) return;
    if (id && this.status.session?.id === id) return;
    const { cancelled } = await connection.switchSession(path);
    if (cancelled || this.connection !== connection) return;
    await this.syncSession(connection);
  }

  private applyState(state: Awaited<ReturnType<AgentConnection["getState"]>>) {
    this.status.model = state.model && `${state.model.provider}/${state.model.id}`;
    this.status.session = {
      id: state.sessionId,
      ...(state.sessionName ? { name: state.sessionName } : {}),
    };
    this.sessionFile = state.sessionFile;
    this.updateTarget();
  }

  /** 文件写入后才把会话从 ID 目标升级成文件目标，重载时才能按文件恢复。 */
  private updateTarget() {
    const file =
      this.sessionFile && (this.options.fileExists?.(this.sessionFile) ?? true)
        ? this.sessionFile
        : undefined;
    this.target = file ? { kind: "file", path: file } : { kind: "id", id: this.status.session!.id };
    this.options.remember(this.target);
  }

  private currentStatus(): SessionStatus {
    return { ...this.status, dialog: this.dialogs.values().next().value };
  }

  private isStopping() {
    return this.status.phase === "stopping";
  }

  private emit(update: SessionUpdate) {
    for (const listener of [...this.listeners]) listener(update);
  }

  private publishSnapshot() {
    this.emit({
      type: "snapshot",
      entries: this.transcript.snapshot(),
      status: this.currentStatus(),
    });
  }

  private emitEntry(entry: TranscriptEntry) {
    this.emit({ type: "entry", entry });
  }

  private publishStatus() {
    this.emit({ type: "status", status: this.currentStatus() });
  }

  private setPhase(phase: SessionStatus["phase"], message?: string) {
    this.status.phase = phase;
    this.status.message = message;
    this.publishStatus();
  }

  private refreshTarget() {
    if (this.target.kind === "id") this.updateTarget();
  }

  private disconnect(connection: AgentConnection, message: string) {
    if (this.connection !== connection) return;
    const awaitingAcceptance = this.acceptingPrompt !== undefined;
    this.dispose();
    this.setPhase("offline", String(message).slice(0, 12_000));
    if (awaitingAcceptance) this.emit({ type: "prompt_result", accepted: false });
  }

  private commandFailed(connection: AgentConnection, error: unknown) {
    if (this.connection !== connection) return;
    this.emitEntry(this.transcript.append("error", String(error)));
    this.setPhase(this.activeRun ? "running" : "idle");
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
        this.emitEntry(
          this.transcript.append(event.level === "error" ? "error" : "notice", event.message),
        );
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
        if (this.status.phase === "idle") this.setPhase("running");
        break;
      case "assistant_delta":
        this.emitEntry(this.transcript.appendAssistantDelta(event.text));
        break;
      case "assistant_end":
        {
          const entry = this.transcript.finishAssistant(event.text, event.error);
          if (entry) this.emitEntry(entry);
        }
        break;
      case "tool_start":
        this.emitEntry(this.transcript.startTool(event.callId, event.name, event.input));
        break;
      case "tool_update":
      case "tool_end": {
        const entry =
          event.type === "tool_update"
            ? this.transcript.updateTool(event.callId, event.output)
            : this.transcript.endTool(event.callId, event.output, event.isError);
        if (entry) this.emitEntry(entry);
        break;
      }
      case "agent_settled": {
        this.activeRun = false;
        const changed = this.transcript.finishRun(event.aborted || this.isStopping());
        for (const entry of changed) this.emitEntry(entry);
        if (!this.isStopping()) {
          if (event.aborted) this.emitEntry(this.transcript.append("notice", "已停止。"));
          this.refreshTarget();
          if (this.status.phase === "running") this.setPhase("idle");
        }
        break;
      }
      case "extension_ui_request":
        this.handleDialog(event.request);
        break;
      case "extension_error":
        // 来源写进条目，同一条文本出错时能看出是哪个扩展的哪个事件。
        this.emitEntry(
          this.transcript.append(
            "error",
            `${event.error}\n来源：${event.extensionPath}${event.event ? ` · ${event.event}` : ""}`,
          ),
        );
        break;
    }
  }
}
