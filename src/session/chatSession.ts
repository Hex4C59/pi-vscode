// 会话：把一次 Pi 连接、会话身份、轮次和侧栏记录整理在一起。
import { t } from "../shared/i18n";
import type {
  AgentCommand,
  AgentConnection,
  AgentEvent,
  AgentModel,
  AgentPort,
  AgentQueue,
  AgentStartupFailure,
  AgentUiRequest,
  AgentWritePreview,
  PreparedPrompt,
  PromptDisposition,
} from "./agentPort";
import type { PluginDisplay } from "../contracts/sidebar";
import type { SessionHistory, SessionSummary, SessionTarget } from "./sessionHistory";
import { Transcript, type TranscriptEntry } from "./transcript";

type WriteApproval = Extract<AgentUiRequest, { method: "write_approval" }>;
type ToolApproval = Extract<AgentUiRequest, { method: "tool_approval" }>;

export type SessionDialog = { id: string; title: string } & (
  | ({ method: "write_approval" } & Pick<AgentWritePreview, "tool" | "path" | "refreshed">)
  | { method: "tool_approval"; tool: string; input: string }
  | { method: "select"; presentation?: "permissions"; options: string[] }
  | { method: "confirm"; message: string }
  | { method: "input"; placeholder?: string }
  | { method: "editor"; prefill?: string }
);

/** 普通提问、运行中的插话与追加。 */
export type PromptMode = "prompt" | "steer" | "follow_up";

type SubmittedUser = { id: number; mode: PromptMode; text: string };

/** 页面据此启用操作；会话是唯一决定者。 */
export interface SessionActions {
  canPrompt: boolean;
  canStop: boolean;
  /** 运行中可以插话或追加。 */
  canEnqueue: boolean;
  canManageSessions: boolean;
  canChangeSettings: boolean;
  canOpenPiTerminal: boolean;
}

export interface SessionStatus {
  pendingNewSessionId?: number;
  pluginsPending?: boolean;
  pluginDisplay?: PluginDisplay;
  phase: "offline" | "starting" | "idle" | "running" | "stopping" | "working";
  workspace?: string;
  model?: { provider: string; id: string };
  thinkingLevel?: string;
  hasPermissionsCommand?: boolean;
  session?: { id: string; name?: string };
  message?: string;
  dialog?: SessionDialog;
  /** Pi 待投递的队列；空队列时省略。 */
  queue?: { steering: string[]; followUp: string[] };
  startupDiagnostic?: AgentStartupFailure;
  actions: SessionActions;
}

/** 设置页需要的候选；生效值仍是 status 里的模型与档位。 */
export interface SessionSettings {
  sessionId: string;
  model?: { provider: string; id: string };
  models: Array<{ provider: string; id: string }>;
  thinkingLevels: string[];
}

export type SessionUpdate =
  | { type: "snapshot"; entries: TranscriptEntry[]; status: SessionStatus }
  | { type: "status"; status: SessionStatus }
  | { type: "entry"; entry: TranscriptEntry }
  | { type: "draft"; text: string }
  /** 把停止时取回的队列文字接在页面草稿后面。 */
  | { type: "draft_append"; text: string };

/** 手动可控的 Promise；用于先占住提问接受流程再发起 RPC。 */
function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (error: Error) => void = () => {};
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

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
  private connecting?: Promise<void>;
  private exiting = Promise.resolve();
  private exitPending = false;
  private connectionRevision = 0;
  private nextCreationId = 0;
  private pendingCreation?: { id: number; target: SessionTarget };
  private pluginRevision = 0;
  private permissionsRequest?: AgentConnection;
  private historyPicker?: AbortController;
  private extensionCatalog?: Promise<AgentCommand[]>;
  private readonly pluginStatuses = new Map<string, string>();
  private readonly pluginWidgets = new Map<string, PluginDisplay["widgets"][number]>();
  private readonly transcript = new Transcript();
  private readonly dialogs = new Map<string, SessionDialog | WriteApproval | ToolApproval>();
  private acceptingPrompt?: Promise<PromptDisposition>;
  private readonly submittedUsers = new Set<SubmittedUser>();
  private submittingUser?: SubmittedUser;
  private dequeuedUser?: SubmittedUser;
  /** 连接或会话变化时，用它结束挂起的设置请求。 */
  private readonly pendingSettings = new Set<(error: Error) => void>();
  private activeRun = false;
  private stoppingApprovals?: Set<string>;
  private resumeSettings?: { model?: AgentModel; thinkingLevel?: string };
  private supportsImages = false;
  private target: SessionTarget;
  private sessionFile?: string;
  private readonly status: SessionStatus;
  private readonly listeners = new Set<(update: SessionUpdate) => void>();

  constructor(private readonly options: ChatSessionOptions) {
    this.target = options.initialTarget;
    this.status = {
      phase: "offline",
      workspace: options.workspace?.name,
      message: options.workspace ? t("尚未连接 Pi") : t("请先打开一个工作区文件夹。"),
      actions: {
        canPrompt: false,
        canStop: false,
        canEnqueue: false,
        canManageSessions: false,
        canChangeSettings: false,
        canOpenPiTerminal: false,
      },
    };
  }

  /** 把宿主保留的记录发给刚加载的侧栏。 */
  snapshot() {
    this.publishSnapshot();
  }

  /** 返回当前记录和状态的副本，供宿主组装页面快照。 */
  getSnapshot(): { entries: TranscriptEntry[]; status: SessionStatus } {
    return { entries: this.transcript.snapshot(), status: this.currentStatus() };
  }

  /** 订阅会话更新，返回解绑函数。 */
  subscribe(listener: (update: SessionUpdate) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** 等连接就绪后再允许发送消息，并恢复 Pi 的当前历史。 */
  connect(): Promise<void> {
    if (!this.options.openPort) return Promise.resolve();
    return (this.connecting ??= this.startConnection(this.options.openPort));
  }

  private async startConnection(openPort: NonNullable<ChatSessionOptions["openPort"]>) {
    const revision = this.connectionRevision;
    this.status.startupDiagnostic = undefined;
    this.setPhase("starting");
    if (this.exitPending) await this.exiting;
    if (revision !== this.connectionRevision) return;
    const requested = this.target;
    const port = openPort(this.target);
    const connection = port.open((event) => {
      if (this.connection === connection) this.onEvent(connection, event);
    });
    this.connection = connection;
    try {
      let state = await connection.getState();
      if (this.connection !== connection) return;
      const restore = this.resumeSettings;
      if (
        restore?.model &&
        (state.model?.provider !== restore.model.provider || state.model?.id !== restore.model.id)
      ) {
        await connection.setModel(restore.model);
        if (this.connection !== connection) return;
        state = await connection.getState();
        if (this.connection !== connection) return;
      }
      if (restore?.thinkingLevel !== undefined && state.thinkingLevel !== restore.thinkingLevel) {
        await connection.setThinkingLevel(restore.thinkingLevel);
        if (this.connection !== connection) return;
        state = await connection.getState();
        if (this.connection !== connection) return;
      }
      const history = await connection.getEntries();
      if (this.connection !== connection) return;
      this.resumeSettings = undefined;
      this.applyState(state);
      this.transcript.replace(history);
      if (requested.kind === "file" && requested.path !== state.sessionFile)
        this.transcript.append("notice", t("原会话文件不可用，已接续 Pi 最近的可读会话。"));
      this.status.phase = this.activeRun ? "running" : "idle";
      this.status.message = undefined;
      this.extensionCatalog = this.listExtensionCommands(connection);
      void this.extensionCatalog.then(
        (commands) => {
          if (this.connection !== connection) return;
          this.status.hasPermissionsCommand = commands.some(({ name }) => name === "permissions");
          this.publishStatus();
        },
        () => {
          /* 命令目录不可用时仍可继续聊天。 */
        },
      );
      this.publishSnapshot();
    } catch (error) {
      this.disconnect(connection, String(error));
    }
  }

  /** 普通提问只能在空闲时提交，插话和追加只能在运行中提交。 */
  async submitPrompt(
    text: string,
    prepare?: () => Promise<PreparedPrompt | undefined>,
    mode: PromptMode = "prompt",
  ): Promise<boolean> {
    const connection = this.connection;
    const running = this.status.phase === "running";
    if (!connection || this.acceptingPrompt || !text.trim()) return false;
    if (mode === "prompt" ? !this.currentStatus().actions.canPrompt : !running) return false;
    let prompt: PreparedPrompt = { text };
    if (prepare) {
      const sessionId = this.status.session?.id;
      // 运行中不换成 working，否则侧栏会误判本轮结束。
      if (mode === "prompt") this.setPhase("working");
      let prepared: PreparedPrompt | undefined;
      try {
        const next = await prepare();
        if (
          this.connection === connection &&
          this.status.session?.id === sessionId &&
          !this.dialogs.size &&
          (mode === "prompt" ? !this.activeRun : this.status.phase === "running")
        ) {
          if (next?.images?.length && !this.supportsImages)
            throw new Error(t("当前模型不支持图片，请切换模型或移除图片。"));
          prepared = next;
        }
      } finally {
        if (prepared === undefined && mode === "prompt" && this.connection === connection) {
          this.setPhase(this.activeRun ? "running" : "idle");
        }
      }
      if (prepared === undefined) return false;
      prompt = prepared;
    }
    if (mode === "prompt") this.setPhase("running");
    const { text: message, images } = prompt;
    const entry = this.transcript.append(
      "user",
      images?.length ? t("{0}\n[图片]", message) : message,
    );
    const submission = { id: entry.id, mode, text: message };
    this.submittedUsers.add(submission);
    this.submittingUser = submission;
    this.emitEntry(entry);
    // 先占住接受流程，紧接着到达的「停止」必须等它结算。
    const gate = deferred<PromptDisposition>();
    this.acceptingPrompt = gate.promise;
    const acceptance =
      mode === "prompt"
        ? message.trim() === "/permissions" && !images?.length && this.status.hasPermissionsCommand
          ? this.requestPermissions(connection)
          : connection.submitPrompt(message, images)
        : mode === "steer"
          ? connection.steer(message, images)
          : connection.followUp(message, images);
    acceptance.then(gate.resolve, gate.reject);
    try {
      const disposition = await gate.promise;
      if (this.connection !== connection) return false;
      if (disposition === "handled") this.submittedUsers.delete(submission);
      if (disposition === "handled" && !this.activeRun && !this.isStopping()) {
        await this.refreshAfterHandled(connection);
        if (this.connection !== connection) return false;
        this.setPhase("idle");
      }
      return true;
    } catch (error) {
      if (this.connection !== connection) return false;
      this.submittedUsers.delete(submission);
      if (!this.isStopping()) this.commandFailed(connection, error);
      return false;
    } finally {
      if (this.submittingUser === submission) this.submittingUser = undefined;
      if (this.acceptingPrompt === gate.promise) this.acceptingPrompt = undefined;
    }
  }

  /** 停止本轮全部工作：先清空队列再中止，把未投递的文字还给页面。 */
  async stop() {
    const connection = this.connection;
    if (!connection || this.status.phase !== "running") return;
    const approvals = new Set<string>();
    this.stoppingApprovals = approvals;
    this.setPhase("stopping");
    for (const [id, dialog] of this.dialogs) {
      if ("preview" in dialog || "approval" in dialog) {
        this.dialogs.delete(id);
        approvals.add(id);
      } else this.answerDialog(id, null);
    }
    this.publishStatus();
    try {
      // 等 Pi 收下提问，期间侧栏可能已断开这条连接。
      await this.acceptingPrompt?.catch(() => undefined);
      if (this.connection !== connection) return;
      // Pi 会继续执行仍在队列里的消息，先清空才能真的停下。
      let cleared: AgentQueue | undefined;
      try {
        cleared = await connection.clearQueue();
      } catch (error) {
        if (this.connection !== connection) return;
        this.emitEntry(this.transcript.append("error", String(error)));
      }
      if (this.connection !== connection) return;
      this.status.queue = undefined;
      const restored = cleared ? [...cleared.steering, ...cleared.followUp].join("\n\n") : "";
      if (restored) this.emit({ type: "draft_append", text: restored });
      // 先中止再交付工具确认的取消，避免已批准的同批工具趁空档开始执行。
      const stopped = connection.stop();
      this.stoppingApprovals = undefined;
      for (const id of approvals) connection.answerDialog(id, null);
      await stopped;
      if (this.connection !== connection) return;
      this.clearSubmittedUsers();
      for (const entry of this.transcript.finishRun(true)) this.emitEntry(entry);
      this.emitEntry(this.transcript.append("notice", t("已停止。")));
      this.refreshTarget();
      this.setPhase("idle");
    } catch (error) {
      this.commandFailed(connection, error);
    }
  }

  /** 在欢迎页可接续已就绪的空会话，其他情况向 Pi 申请独立会话。 */
  async newSession(reuseEmpty = false) {
    if (!this.connection || !this.currentStatus().actions.canManageSessions) return;
    const creation = { id: ++this.nextCreationId, target: this.target };
    const checkEmpty =
      reuseEmpty &&
      this.target.kind === "id" &&
      !this.status.session?.name &&
      !this.status.pluginsPending &&
      this.transcript.snapshot().length === 0;
    if (!checkEmpty) this.pendingCreation = creation;
    await this.whileIdle(async (connection) => {
      try {
        if (checkEmpty) {
          // 欢迎页里可能藏着插件记录，只有 Pi 的状态和整棵历史都为空才可复用。
          const [state, history] = await Promise.all([
            connection.getState(),
            connection.getEntries(),
          ]);
          if (this.connection !== connection || this.activeRun || this.dialogs.size) return;
          if (
            state.idleWithoutMessages &&
            state.sessionId === this.status.session?.id &&
            !state.sessionName &&
            history.initialSettingsOnly &&
            !this.status.pluginsPending &&
            !this.status.queue &&
            !this.transcript.snapshot().length &&
            (!state.sessionFile || this.options.fileExists?.(state.sessionFile) === false)
          )
            return;
          this.pendingCreation = creation;
          this.publishStatus();
        }
        const { cancelled } = await connection.newSession();
        if (!cancelled && this.connection === connection) await this.syncSession(connection);
      } catch (error) {
        this.disconnect(connection, t("未能确认新会话。请重新连接 Pi。{0}", String(error)));
      } finally {
        if (this.pendingCreation === creation) this.pendingCreation = undefined;
      }
    });
  }

  /** 新建尚未确认时，关闭挂起的连接并接回新建前的会话。 */
  async returnToSession(creationId: number) {
    const creation = this.pendingCreation;
    if (!creation || creation.id !== creationId) return;
    this.restart();
    this.target = creation.target;
    this.options.remember(this.target);
    await this.connect();
  }

  /** 选择一条已保存会话并在空闲时切换。 */
  async pickSession(
    pick: (
      sessions: Promise<SessionSummary[]>,
      signal: AbortSignal,
    ) => Promise<SessionSummary | undefined>,
  ) {
    await this.whileIdle(async (connection) => {
      const controller = new AbortController();
      this.historyPicker = controller;
      let chosen: SessionSummary | undefined;
      try {
        // 先把窗口交给工作台，SDK 初始化和磁盘扫描随后进行。
        const sessions = Promise.resolve().then(
          () => this.options.history?.list(controller.signal) ?? [],
        );
        chosen = await pick(sessions, controller.signal);
      } finally {
        controller.abort();
        if (this.historyPicker === controller) this.historyPicker = undefined;
      }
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
            t(
              "Pi 没有可用模型。请在终端运行 pi 并用 /login 登录，或给 VS Code 的进程配置模型 API 密钥，然后重新载入窗口。",
            ),
          ),
        );
        return;
      }
      const model = await pick(models);
      if (!model || this.connection !== connection) return;
      await connection.setModel(model);
    });
  }

  /** 读取当前会话的设置候选；生效值从 Pi 重新确认。 */
  async readSettings(): Promise<SessionSettings> {
    return this.settingsOperation(async (connection) => {
      const state = await connection.getState();
      if (this.connection !== connection) throw new Error(t("连接已切换"));
      this.applyState(state);
      this.publishStatus();
      return this.candidates(connection, state);
    });
  }

  /** 选择模型并返回新候选；Pi 可能同时调整档位。 */
  async setModel(model: AgentModel): Promise<SessionSettings> {
    return this.settingsOperation(async (connection) => {
      const models = await connection.listModels();
      if (!models.some((item) => item.provider === model.provider && item.id === model.id))
        throw new Error(t("Pi 没有提供模型 {0}/{1}。", model.provider, model.id));
      await connection.setModel(model);
      if (this.connection !== connection) throw new Error(t("连接已切换"));
      const state = await connection.getState();
      if (this.connection !== connection) throw new Error(t("连接已切换"));
      this.applyState(state);
      this.publishStatus();
      return this.candidates(connection, state);
    });
  }

  /** 设置推理档位，并重新读取 Pi 钳制后的值。 */
  async setThinkingLevel(level: string): Promise<SessionSettings> {
    return this.settingsOperation(async (connection) => {
      // 先校验当前模型的候选，未知档位不写 Pi。
      const levels = await connection.listThinkingLevels();
      if (this.connection !== connection) throw new Error(t("连接已切换"));
      if (!levels.includes(level)) throw new Error(t("Pi 没有提供推理档位 {0}。", level));
      await connection.setThinkingLevel(level);
      if (this.connection !== connection) throw new Error(t("连接已切换"));
      const confirmed = await connection.getState();
      if (this.connection !== connection) throw new Error(t("连接已切换"));
      this.applyState(confirmed);
      this.publishStatus();
      return this.candidates(connection, confirmed);
    });
  }

  /** 在当前 Pi 会话打开插件菜单，收到的选择请求沿用普通 Pi 对话框。 */
  async openPermissions() {
    if (!this.status.hasPermissionsCommand || !this.currentStatus().actions.canChangeSettings)
      return;
    await this.settingsOperation((connection) => this.requestPermissions(connection));
  }

  private async requestPermissions(connection: AgentConnection) {
    this.permissionsRequest = connection;
    try {
      return await connection.submitPrompt("/permissions");
    } finally {
      if (this.permissionsRequest === connection) this.permissionsRequest = undefined;
    }
  }

  /** 包管理成功后，提醒当前窗口重新加载。 */
  markPluginsPending() {
    this.pluginRevision++;
    this.status.pluginsPending = true;
    this.publishStatus();
  }

  /** 空闲时接续当前会话，返回新进程实际发现的扩展命令。 */
  async applyPlugins() {
    if (!this.currentStatus().actions.canManageSessions || this.acceptingPrompt || this.activeRun)
      throw new Error(t("请等当前任务和审批结束后再应用插件变更。"));
    const revision = this.pluginRevision;
    const id = this.status.session!.id;
    this.restart();
    await this.connect();
    if (this.status.phase === "offline") throw new Error(this.status.message);
    if (id !== this.status.session?.id) throw new Error(t("Pi 重启后会话已变化，请检查当前会话。"));
    const connection = this.connection;
    if (!connection) throw new Error(t("Pi 尚未连接。"));
    const commands = await this.extensionCatalog!;
    if (this.connection !== connection) throw new Error(t("Pi 连接已切换。"));
    if (revision === this.pluginRevision) this.status.pluginsPending = false;
    this.publishStatus();
    return commands.map(({ name }) => name);
  }

  private restart() {
    this.resumeSettings = { model: this.status.model, thinkingLevel: this.status.thinkingLevel };
    this.abortSettings(t("Pi 正在重启，设置未生效。"));
    this.dispose();
  }

  /** 为输入候选读取当前会话的命令，期间用户仍可继续操作。 */
  async readExtensionCommands(sessionId: string): Promise<AgentCommand[]> {
    const connection = this.connection;
    if (
      !connection ||
      !this.currentStatus().actions.canPrompt ||
      this.status.session?.id !== sessionId
    )
      throw new Error(t("Pi 会话尚不可用。"));
    const commands = await this.listExtensionCommands(connection);
    if (this.connection !== connection || this.status.session?.id !== sessionId)
      throw new Error(t("Pi 会话已切换。"));
    return commands;
  }

  /** 命令选择只列出 Pi 判为扩展来源的命令，选中后把调用写进草稿。 */
  async pickCommand(pick: (commands: AgentCommand[]) => Promise<AgentCommand | undefined>) {
    await this.whileIdle(async (connection) => {
      const commands = await this.listExtensionCommands(connection);
      if (this.connection !== connection) return;
      if (!commands.length) {
        this.emitEntry(this.transcript.append("notice", t("Pi 没有发现可用的扩展命令。")));
        return;
      }
      const command = await pick(commands);
      if (!command || this.connection !== connection) return;
      this.emit({ type: "draft", text: `/${command.name}` });
    });
  }

  /** 只提供仍待回答的写入预览，供宿主打开只读 Diff。 */
  getWritePreview(id: string): AgentWritePreview | undefined {
    const dialog = this.dialogs.get(id);
    return dialog?.method === "write_approval" && "preview" in dialog ? dialog.preview : undefined;
  }

  /** 只回应仍然有效的 Pi 弹窗，避免侧栏重新加载后发出重复响应。 */
  answerDialog(id: string, value: string | boolean | null) {
    const dialog = this.dialogs.get(id);
    if (!dialog || !this.connection) return;
    this.dialogs.delete(id);
    const confirm =
      dialog.method === "confirm" ||
      dialog.method === "write_approval" ||
      dialog.method === "tool_approval";
    const valid = confirm ? typeof value === "boolean" : typeof value === "string";
    this.connection.answerDialog(id, valid ? value : null);
    this.publishStatus();
  }

  /** 先断开会话对旧连接的引用，再让子进程退出。 */
  dispose() {
    this.historyPicker?.abort();
    this.connectionRevision++;
    this.connecting = undefined;
    this.pendingCreation = undefined;
    this.stoppingApprovals = undefined;
    this.permissionsRequest = undefined;
    this.extensionCatalog = undefined;
    this.status.hasPermissionsCommand = false;
    const connection = this.connection;
    if (!connection) return;
    this.connection = undefined;
    this.pluginStatuses.clear();
    this.pluginWidgets.clear();
    this.clearSubmittedUsers();
    this.acceptingPrompt = undefined;
    this.dialogs.clear();
    this.status.model = undefined;
    this.status.queue = undefined;
    this.activeRun = false;
    this.exitPending = true;
    const exiting = Promise.all([this.exiting, connection.dispose()]).then(() => {
      if (this.exiting === exiting) this.exitPending = false;
    });
    this.exiting = exiting;
    for (const entry of this.transcript.finishRun(false)) this.emitEntry(entry);
  }

  /** 等待已释放的连接全部退出，以便接手工作目录。 */
  waitForExit(): Promise<void> {
    return this.exiting;
  }

  private async listExtensionCommands(connection: AgentConnection) {
    return (await connection.listCommands()).filter(({ source }) => source === "extension");
  }

  private async whileIdle(action: (connection: AgentConnection) => Promise<void>) {
    const connection = this.connection;
    if (!connection || !this.currentStatus().actions.canManageSessions) return;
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
    if (
      state.sessionName !== this.status.session?.name ||
      state.model?.provider !== this.status.model?.provider ||
      state.model?.id !== this.status.model?.id ||
      Boolean(state.supportsImages) !== this.supportsImages
    ) {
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
    this.status.queue = undefined;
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
    if (state.sessionId !== this.status.session?.id) this.clearSubmittedUsers();
    this.status.model = state.model ? { ...state.model } : undefined;
    this.supportsImages = state.supportsImages ?? false;
    this.status.thinkingLevel = state.thinkingLevel;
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
    const settingsAvailable = this.dialogs.size === 0 && this.pendingSettings.size === 0;
    const idle = this.status.phase === "idle" && settingsAvailable;
    const running = this.status.phase === "running";
    const dialog = this.dialogs.values().next().value;
    return {
      ...this.status,
      ...(this.pendingCreation && { pendingNewSessionId: this.pendingCreation.id }),
      ...(this.pluginStatuses.size || this.pluginWidgets.size
        ? {
            pluginDisplay: {
              statuses: Array.from(this.pluginStatuses, ([key, text]) => ({ key, text })),
              widgets: [...this.pluginWidgets.values()],
            },
          }
        : {}),
      dialog:
        dialog && "preview" in dialog
          ? {
              id: dialog.id,
              method: dialog.method,
              title: t("写入审批"),
              tool: dialog.preview.tool,
              path: dialog.preview.path,
              refreshed: dialog.preview.refreshed,
            }
          : dialog && "approval" in dialog
            ? {
                id: dialog.id,
                method: "tool_approval",
                title: t("工具执行审批"),
                tool: dialog.approval.tool,
                input: dialog.approval.input,
              }
            : dialog,
      actions: {
        canPrompt: idle,
        canStop: running,
        canEnqueue: running,
        canManageSessions: idle,
        canChangeSettings: idle || (running && settingsAvailable),
        canOpenPiTerminal: this.status.startupDiagnostic !== undefined,
      },
    };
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
    this.abortSettings(t("Pi 已断开，设置未生效。"));
    this.dispose();
    this.setPhase("offline", String(message).slice(0, 12_000));
  }

  /** 结束所有挂起的设置请求，旧结果不再能写当前状态。 */
  private abortSettings(message: string) {
    for (const reject of [...this.pendingSettings]) reject(new Error(message));
    this.pendingSettings.clear();
  }

  private commandFailed(connection: AgentConnection, error: unknown) {
    if (this.connection !== connection) return;
    this.emitEntry(this.transcript.append("error", String(error)));
    this.setPhase(this.activeRun ? "running" : "idle");
  }

  /** 设置操作串行执行；忙时直接拒绝，避免并发写同一连接。 */
  private async settingsOperation<T>(
    action: (connection: AgentConnection) => Promise<T>,
  ): Promise<T> {
    const connection = this.connection;
    if (!connection) throw new Error(t("Pi 尚未连接。"));
    if (!this.currentStatus().actions.canChangeSettings)
      throw new Error(t("Pi 正在处理上一项操作，请稍后再改设置。"));
    const startedIdle = this.status.phase === "idle";
    // 会话一变，挂起的设置请求立即结束，不让旧结果写回新状态。
    let abort: (error: Error) => void = () => {};
    const aborted = new Promise<never>((_, reject) => {
      abort = (error: Error) => reject(error);
      this.pendingSettings.add(abort);
    });
    try {
      if (startedIdle) this.setPhase("working");
      else this.publishStatus();
      return await Promise.race([action(connection), aborted]);
    } catch (error) {
      throw error instanceof Error ? error : new Error(String(error));
    } finally {
      // 只移除自己，别把其他仍在进行的设置一并解除。
      this.pendingSettings.delete(abort);
      if (this.connection === connection) {
        if (startedIdle && this.status.phase === "working")
          this.setPhase(this.activeRun ? "running" : "idle");
        else this.publishStatus();
      }
    }
  }

  /** 从 Pi 重新读取候选，返回设置页需要的最小集合。 */
  private async candidates(
    connection: AgentConnection,
    state: Awaited<ReturnType<AgentConnection["getState"]>>,
  ): Promise<SessionSettings> {
    const [models, thinkingLevels] = await Promise.all([
      connection.listModels(),
      connection.listThinkingLevels(),
    ]);
    if (this.connection !== connection) throw new Error(t("连接已切换"));
    return {
      sessionId: state.sessionId,
      ...(state.model ? { model: state.model } : {}),
      models,
      thinkingLevels,
    };
  }

  private handleDialog(connection: AgentConnection, event: AgentUiRequest) {
    switch (event.method) {
      case "write_approval":
      case "tool_approval":
      case "select":
      case "confirm":
      case "input":
      case "editor":
        if (
          (event.method === "tool_approval" || event.method === "write_approval") &&
          this.stoppingApprovals
        ) {
          this.stoppingApprovals.add(event.id);
          break;
        }
        if (
          event.method === "select" &&
          this.permissionsRequest === connection &&
          (!this.activeRun || /^Select permission mode(?:$| \(current: .+\)$)/.test(event.title))
        ) {
          this.permissionsRequest = undefined;
          this.dialogs.set(event.id, { ...event, presentation: "permissions" });
        } else this.dialogs.set(event.id, event);
        if (this.isStopping()) this.answerDialog(event.id, null);
        else this.publishStatus();
        break;
      case "notify":
        this.emitEntry(
          this.transcript.append(event.level === "error" ? "error" : "notice", event.message),
        );
        break;
      case "setStatus":
        if (event.statusText === undefined) this.pluginStatuses.delete(event.statusKey);
        else this.pluginStatuses.set(event.statusKey, event.statusText);
        this.publishStatus();
        break;
      case "setWidget":
        if (!event.widgetLines) this.pluginWidgets.delete(event.widgetKey);
        else
          this.pluginWidgets.set(event.widgetKey, {
            key: event.widgetKey,
            lines: event.widgetLines,
            placement: event.widgetPlacement ?? "aboveEditor",
          });
        this.publishStatus();
        break;
      case "set_editor_text":
        this.emit({ type: "draft", text: event.text });
        break;
    }
  }

  private clearSubmittedUsers() {
    this.submittedUsers.clear();
    this.submittingUser = undefined;
    this.dequeuedUser = undefined;
  }

  private trackUserQueue(mode: "steer" | "follow_up", before: string[], after: string[]) {
    if (this.submittingUser?.mode === mode && after.length === before.length + 1) {
      // 入队文本已经过 Pi 的输入扩展与模板展开。
      this.submittingUser.text = after[after.length - 1];
    } else if (!this.isStopping() && after.length + 1 === before.length) {
      // Pi 在用户消息之前报告从哪条队列移除了哪一项，同文插话与追加也能区分。
      const text = before.find((item, index) => item !== after[index]);
      this.dequeuedUser = [...this.submittedUsers].find(
        (item) => item.mode === mode && item.text === text,
      );
    }
  }

  private recordDeliveredUser(text: string, timestamp?: number) {
    const pending = [...this.submittedUsers];
    const submitted =
      this.dequeuedUser ??
      pending.find((item) => item.mode === "prompt") ??
      (!this.status.queue ? pending.find((item) => item.text === text) : undefined);
    this.dequeuedUser = undefined;
    if (submitted) this.submittedUsers.delete(submitted);
    this.emitEntry(this.transcript.recordUser(text, timestamp, submitted?.id));
  }

  private onEvent(connection: AgentConnection, event: AgentEvent) {
    switch (event.type) {
      case "session_info_changed":
        if (this.status.session && this.status.session.name !== event.name) {
          this.status.session = { ...this.status.session, name: event.name };
          this.publishStatus();
        }
        break;
      case "state": {
        const changed = event.state.sessionId !== this.status.session?.id;
        this.applyState(event.state);
        // 会话身份或连接变了，旧设置结果不再属于当前页面。
        if (changed) this.abortSettings(t("Pi 已切换会话，设置未生效。"));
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
      case "user_message":
        this.recordDeliveredUser(event.text, event.timestamp);
        break;
      case "assistant_start":
        this.transcript.startAssistant(event.metadata);
        break;
      case "assistant_delta":
        this.emitEntry(this.transcript.appendAssistantDelta(event.text));
        break;
      case "assistant_end":
        {
          const entry = this.transcript.finishAssistant(event.text, event.error, event.metadata);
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
            : this.transcript.endTool(event.callId, event.output, event.isError, event.durationMs);
        if (entry) this.emitEntry(entry);
        if (event.type === "tool_end") {
          for (const [id, dialog] of this.dialogs) {
            const callId =
              "preview" in dialog
                ? dialog.preview.callId
                : "approval" in dialog
                  ? dialog.approval.callId
                  : undefined;
            if (callId === event.callId) {
              this.dialogs.delete(id);
              this.publishStatus();
            }
          }
        }
        break;
      }
      case "agent_settled": {
        this.activeRun = false;
        this.clearSubmittedUsers();
        const hadQueue = this.status.queue !== undefined;
        let hadApproval = false;
        for (const [id, dialog] of this.dialogs) {
          if ("preview" in dialog || "approval" in dialog) {
            this.dialogs.delete(id);
            hadApproval = true;
          }
        }
        this.status.queue = undefined;
        const changed = this.transcript.finishRun(event.aborted || this.isStopping());
        for (const entry of changed) this.emitEntry(entry);
        if (!this.isStopping()) {
          if (event.aborted) this.emitEntry(this.transcript.append("notice", t("已停止。")));
          this.refreshTarget();
          if (this.status.phase === "running") this.setPhase("idle");
          else if (hadQueue || hadApproval) this.publishStatus();
        } else if (hadQueue || hadApproval) this.publishStatus();
        break;
      }
      case "queue_update": {
        const { steering, followUp } = event.queue;
        this.trackUserQueue("steer", this.status.queue?.steering ?? [], steering);
        this.trackUserQueue("follow_up", this.status.queue?.followUp ?? [], followUp);
        this.status.queue = steering.length || followUp.length ? { steering, followUp } : undefined;
        this.publishStatus();
        break;
      }
      case "extension_ui_request":
        this.handleDialog(connection, event.request);
        break;
      case "extension_error":
        // 来源写进条目，同一条文本出错时能看出是哪个扩展的哪个事件。
        this.emitEntry(
          this.transcript.append(
            "error",
            t(
              "{0}\n来源：{1}{2}",
              event.error,
              event.extensionPath,
              event.event ? ` · ${event.event}` : "",
            ),
          ),
        );
        break;
    }
  }
}
