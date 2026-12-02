// 页面桥接：把页面动作转给会话，快照与私有回执只送回发起绑定。
import { t, type MessageKey } from "../../shared/i18n";
import {
  type HostToWebview,
  type SidebarModel,
  type SidebarPluginScope,
  type SidebarPluginsSnapshot,
  type SidebarSettingsCandidates,
  type SidebarSnapshot,
  type WebviewToHost,
} from "../../contracts/sidebar";
import { maxReferences } from "../../shared/reference";
import type { AgentCommand, AgentWritePreview } from "../../session/agentPort";
import type { ChatSession, PromptMode } from "../../session/chatSession";
import type { PluginCatalog } from "../../session/pluginCatalog";
import type { SessionSummary } from "../../session/sessionHistory";
import type { Attachments } from "./attachments";
import type { DiagnosticSnapshot } from "./diagnostics";
import type { SelectionLocation, SelectionSnapshot } from "./selection";

// 命令列表里只写来源，不把 Pi 的 scope 原词直接漏到界面上。
const commandScopeText: Record<AgentCommand["sourceInfo"]["scope"], MessageKey> = {
  user: "用户",
  project: "项目",
  temporary: "临时",
};

/** 会话维护的页面状态和设置操作，测试可以改为可控替身。 */
export interface ChatBridgeDependencies {
  snapshot(): SidebarSnapshot;
  subscribe(listener: (update: HostToWebview) => void): () => void;
  connect(): Promise<void>;
  submitPrompt(text: string, mode?: PromptMode): Promise<boolean>;
  readSettings(): Promise<SidebarSettingsCandidates>;
  setModel(model: SidebarModel): Promise<SidebarSettingsCandidates>;
  setThinkingLevel(level: string): Promise<SidebarSettingsCandidates>;
  /** 由会话自己发出 draft 事件，桥接只负责触发选择。 */
  pickCommand(): Promise<unknown>;
}

/** 一个页面绑定：收到动作、发送消息，销毁后不再接收任何结果。 */
export interface ChatBridgeBinding {
  receive(message: WebviewToHost): void;
  dispose(): void;
}

/** 组装桥接；每个页面绑定各自订阅一次会话增量。 */
export function createChatBridge(dependencies: ChatBridgeDependencies) {
  return {
    /** 为一次页面加载建立绑定；重复 ready 不会重复订阅。 */
    bind(post: (message: HostToWebview) => void): ChatBridgeBinding {
      let alive = true;
      let ready = false;
      let unsubscribe: (() => void) | undefined;
      const send = (message: HostToWebview) => {
        if (alive) post(message);
      };

      const settings = (
        requestId: string,
        originSession: string,
        run: () => Promise<SidebarSettingsCandidates>,
      ) => {
        run().then(
          (candidates) =>
            send({
              type: "settings_result",
              requestId,
              sessionId: originSession,
              ok: true,
              candidates,
            }),
          (error: unknown) =>
            send({
              type: "settings_result",
              requestId,
              sessionId: originSession,
              ok: false,
              error: error instanceof Error ? error.message : String(error),
            }),
        );
      };

      const dispatch = (message: WebviewToHost) => {
        switch (message.type) {
          case "set_interface_language":
            return;
          case "ready":
            if (ready) {
              // React 严格模式会重建通道；重复 ready 补一份当前快照即可。
              send(dependencies.snapshot());
              return;
            }
            ready = true;
            send(dependencies.snapshot());
            unsubscribe = dependencies.subscribe((update) => send(update));
            void dependencies.connect();
            return;
          case "connect":
            void dependencies.connect();
            return;
          case "prompt":
            void dependencies.submitPrompt(message.text, promptMode(message.mode)).then(
              (accepted) => send({ type: "prompt_result", requestId: message.requestId, accepted }),
              () => send({ type: "prompt_result", requestId: message.requestId, accepted: false }),
            );
            return;
          case "read_settings": {
            const originSession = dependencies.snapshot().status.session?.id ?? "";
            settings(message.requestId, originSession, () => dependencies.readSettings());
            return;
          }
          case "set_model": {
            const originSession = dependencies.snapshot().status.session?.id ?? "";
            settings(message.requestId, originSession, () => dependencies.setModel(message.model));
            return;
          }
          case "set_thinking_level": {
            const originSession = dependencies.snapshot().status.session?.id ?? "";
            settings(message.requestId, originSession, () =>
              dependencies.setThinkingLevel(message.level),
            );
            return;
          }
          case "pick_command":
            // 选中的命令由会话写进草稿，再随会话事件广播给当前页面。
            void dependencies.pickCommand();
            return;
          // 候选和工作台入口由宿主绑定处理。
          case "open_permissions":
          case "search_files":
          case "search_commands":
          case "stop":
          case "return_to_session":
          case "new_session":
          case "pick_session":
          case "rename_session":
          case "attach_diagnostic":
          case "attach_selection":
          case "attach_image":
          case "paste_image":
          case "image_preview":
          case "copy_code":
          case "open_workspace_file":
          case "open_reference":
          case "open_pi_terminal":
          case "open_write_preview":
          case "apply_plugins":
          case "read_plugins":
          case "install_plugin":
          case "remove_plugin":
          case "update_plugins":
          case "dialog":
            return;
        }
      };

      const dispose = () => {
        if (!alive) return;
        alive = false;
        unsubscribe?.();
        unsubscribe = undefined;
      };

      return {
        receive(message: WebviewToHost) {
          if (!alive) return;
          dispatch(message);
        },
        dispose,
      };
    },
  };
}

/** 宿主需要的工作台能力；测试可以换成替身。 */
export interface ChatHostWorkbench {
  showQuickPick(
    items: Array<Record<string, unknown>> | Promise<Array<Record<string, unknown>>>,
    options: { placeHolder: string; matchOnDescription?: boolean },
    signal?: AbortSignal,
  ): Promise<Record<string, unknown> | undefined>;
  showInformationMessage(message: string): void;
}

export interface ChatHostDependencies extends ChatHostWorkbench {
  session: ChatSession;
  plugins?: PluginCatalog;
  attachments: Attachments | undefined;
  /** 由工作台交付用户明确选择的本地图片。 */
  pickImage(): Promise<string | undefined>;
  /** 选择光标所在行的一条诊断。 */
  pickDiagnostic(): Promise<DiagnosticSnapshot | undefined>;
  /** 读取当前编辑器的主选区。 */
  readSelection(): SelectionSnapshot | undefined;
  /** 把用户选中的整段代码写入工作台剪贴板。 */
  writeClipboard(text: string): PromiseLike<void>;
  /** 让编辑器聚焦记录的选区位置。 */
  openFile(location: { file: string; line?: number }): Promise<void>;
  openSelection(location: SelectionLocation): Promise<void>;
  openPiTerminal(): void;
  openWritePreview(id: string, preview: AgentWritePreview): Promise<void>;
}

function isModel(value: unknown): value is SidebarModel {
  if (!value || typeof value !== "object") return false;
  const model = value as SidebarModel;
  return typeof model.provider === "string" && typeof model.id === "string";
}

function isRequestId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isPluginScope(value: unknown): value is SidebarPluginScope {
  return value === "user" || value === "project";
}

function pluginSource(value: unknown): string | undefined {
  if (typeof value !== "string" || value.includes("\0")) return;
  const source = value.trim();
  if (!source || source.length > 4096) return;
  return source;
}

/** 只把侧栏的两种运行中提交方式当作插话或追加，其他值按普通提问处理。 */
function promptMode(value: unknown): PromptMode | undefined {
  return value === "steer" || value === "follow_up" ? value : undefined;
}

/** 组装宿主：页面动作先校验字段，再交给会话或工作台。 */
export function createChatHost(dependencies: ChatHostDependencies) {
  const { session, attachments } = dependencies;
  const scopeId = attachments?.scopeId ?? "";
  return {
    /** 为一次页面加载建立绑定。 */
    bind(post: (message: HostToWebview) => void): ChatBridgeBinding {
      let alive = true;
      let ready = false;
      let search: AbortController | undefined;
      let pendingDiagnostic: string | undefined;
      let unsubscribe: (() => void) | undefined;
      const send = (message: HostToWebview) => {
        if (alive) post(message);
      };
      // 页面加载脚本时就启动 Pi。连接进度和历史由 ready 的快照交付。
      void session.connect();
      const originSession = () => session.getSnapshot().status.session?.id ?? "";

      const settings = (requestId: string, run: () => Promise<SidebarSettingsCandidates>) => {
        run().then(
          (candidates) =>
            send({
              type: "settings_result",
              requestId,
              sessionId: originSession(),
              ok: true,
              candidates,
            }),
          (error: unknown) =>
            send({
              type: "settings_result",
              requestId,
              sessionId: originSession(),
              ok: false,
              error: error instanceof Error ? error.message : String(error),
            }),
        );
      };

      const plugins = (
        requestId: string,
        run: () => Promise<SidebarPluginsSnapshot>,
        changed = true,
      ) => {
        run().then(
          (snapshot) => {
            if (changed) session.markPluginsPending();
            send({ type: "plugins_result", requestId, ok: true, plugins: snapshot });
          },
          (error: unknown) =>
            send({
              type: "plugins_result",
              requestId,
              ok: false,
              error: error instanceof Error ? error.message : String(error),
            }),
        );
      };

      const showError = (error: Error) => {
        if (alive) dependencies.showInformationMessage(error.message);
      };

      const attachSelection = () => {
        const snapshot = dependencies.readSelection();
        if (!attachments || !snapshot) {
          dependencies.showInformationMessage(t("请在 Pi 使用的工作区文件夹中选中一段代码。"));
          return;
        }
        void attachments.addSelection(snapshot).then((reference) => {
          send({ type: "selection_added", scopeId, reference });
        }, showError);
      };

      const attachDiagnostic = async (
        message: Extract<WebviewToHost, { type: "attach_diagnostic" }>,
      ) => {
        const { requestId } = message;
        if (!isRequestId(requestId) || message.scopeId !== scopeId) return;
        const reply = { type: "diagnostic_settled", requestId, scopeId } as const;
        if (pendingDiagnostic) {
          if (pendingDiagnostic !== requestId)
            send({ ...reply, error: t("请等待当前诊断选择完成。") });
          return;
        }
        pendingDiagnostic = requestId;
        try {
          if (!attachments) throw new Error(t("请先打开 Pi 使用的工作区文件夹。"));
          const snapshot = await dependencies.pickDiagnostic();
          if (!alive) return;
          if (!snapshot) {
            send(reply);
            return;
          }
          const reference = await attachments.addDiagnostic(snapshot);
          send({ type: "diagnostic_added", requestId, scopeId, reference });
        } catch (error) {
          send({ ...reply, error: error instanceof Error ? error.message : String(error) });
        } finally {
          pendingDiagnostic = undefined;
        }
      };

      const attachImage = async () => {
        if (!attachments) return;
        const file = await dependencies.pickImage();
        if (!file || !alive) return;
        const reference = await attachments.addImage(file);
        send({ type: "image_added", scopeId, reference });
      };

      const pasteImage = (message: Extract<WebviewToHost, { type: "paste_image" }>) => {
        const { requestId, bytes, retainedImageId } = message;
        if (!attachments || message.scopeId !== scopeId || !isRequestId(requestId)) return;
        const reply = { type: "paste_image_result", requestId, scopeId } as const;
        if (!(bytes instanceof ArrayBuffer)) {
          send({ ...reply, ok: false, error: t("无法读取剪贴板截图，请重新粘贴。") });
          return;
        }
        try {
          const reference = attachments.addPastedImage(bytes, retainedImageId);
          send({ ...reply, ok: true, reference });
        } catch (error) {
          send({ ...reply, ok: false, error: (error as Error).message });
        }
      };

      const previewImage = (id: string) => {
        if (!attachments || !isRequestId(id)) return;
        void attachments.imagePreview(id).then(
          (preview) => send({ type: "image_preview_result", id, preview }),
          (error: unknown) =>
            send({
              type: "image_preview_result",
              id,
              error: error instanceof Error ? error.message : String(error),
            }),
        );
      };

      const openReference = (id: string) => {
        if (!attachments || !isRequestId(id)) return;
        void attachments
          .locateSelection(id)
          .then((location) => {
            if (alive) return dependencies.openSelection(location);
          })
          .catch(showError);
      };

      const submit = ({
        requestId,
        text,
        referenceIds,
        mode,
      }: Extract<WebviewToHost, { type: "prompt" }>) => {
        if (!isRequestId(requestId) || typeof text !== "string") return;
        if (pendingDiagnostic) {
          send({
            type: "prompt_result",
            requestId,
            accepted: false,
            error: t("请等待当前诊断选择完成。"),
          });
          return;
        }
        if (!Array.isArray(referenceIds) || !referenceIds.every(isRequestId)) {
          send({ type: "prompt_result", requestId, accepted: false, error: t("引用无效。") });
          return;
        }
        if (referenceIds.length > maxReferences) {
          send({
            type: "prompt_result",
            requestId,
            accepted: false,
            error: t("一次最多添加 {0} 项引用。", maxReferences),
          });
          return;
        }
        const prepare = referenceIds.length
          ? async () => {
              if (!attachments) throw new Error(t("请先打开 Pi 使用的工作区文件夹。"));
              const prepared = await attachments.preparePrompt(text, referenceIds);
              // 页面已销毁时，原页面无法再看到这次提交的接受结果。
              return alive ? prepared : undefined;
            }
          : undefined;
        void session.submitPrompt(text, prepare, promptMode(mode)).then(
          (accepted) => send({ type: "prompt_result", requestId, accepted }),
          (error: Error) =>
            send({ type: "prompt_result", requestId, accepted: false, error: error.message }),
        );
      };

      const searchFiles = (message: Extract<WebviewToHost, { type: "search_files" }>) => {
        if (
          !attachments ||
          message.scopeId !== scopeId ||
          !isRequestId(message.requestId) ||
          typeof message.query !== "string" ||
          /\s/u.test(message.query)
        )
          return;
        search?.abort();
        const controller = new AbortController();
        search = controller;
        const reply = {
          type: "file_search_result",
          requestId: message.requestId,
          scopeId,
        } as const;
        void attachments.search(message.query, controller.signal).then(
          (items) => {
            if (!controller.signal.aborted) send({ ...reply, items });
          },
          () => {
            if (!controller.signal.aborted) send({ ...reply, error: t("无法搜索工作区文件。") });
          },
        );
      };

      const searchCommands = ({
        requestId,
        sessionId,
        query,
      }: Extract<WebviewToHost, { type: "search_commands" }>) => {
        if (
          !isRequestId(requestId) ||
          !sessionId ||
          sessionId !== originSession() ||
          typeof query !== "string" ||
          /\s/u.test(query)
        )
          return;
        const reply = { type: "command_search_result", requestId, sessionId } as const;
        const needle = query.toLowerCase();
        void session.readExtensionCommands(sessionId).then(
          (commands) => {
            if (!alive || sessionId !== originSession()) return;
            const items = commands
              .filter(
                ({ name, description }) =>
                  name.toLowerCase().includes(needle) ||
                  description?.toLowerCase().includes(needle),
              )
              .map(({ name, description, sourceInfo }) => ({
                name,
                description,
                scope: t(commandScopeText[sourceInfo.scope]),
              }));
            send({ ...reply, items });
          },
          () => {
            if (alive && sessionId === originSession())
              send({ ...reply, error: t("无法读取 Pi 命令。") });
          },
        );
      };

      const dispatch = (message: WebviewToHost) => {
        switch (message.type) {
          case "set_interface_language":
            return;
          case "ready":
            send({ type: "snapshot", ...session.getSnapshot() });
            send({ type: "reference_scope", scopeId });
            // React 严格模式会重建通道，重复 ready 只补当前状态。
            if (ready) return;
            ready = true;
            unsubscribe = session.subscribe((update) => send(update as HostToWebview));
            return;
          case "prompt":
            submit(message);
            return;
          case "search_files":
            searchFiles(message);
            return;
          case "search_commands":
            searchCommands(message);
            return;
          case "read_settings":
            if (!isRequestId(message.requestId)) return;
            settings(message.requestId, () => session.readSettings());
            return;
          case "set_model":
            if (!isRequestId(message.requestId) || !isModel(message.model)) return;
            settings(message.requestId, () => session.setModel(message.model));
            return;
          case "open_permissions":
            void session.openPermissions().catch(showError);
            return;
          case "set_thinking_level":
            if (!isRequestId(message.requestId) || typeof message.level !== "string") return;
            settings(message.requestId, () => session.setThinkingLevel(message.level));
            return;
          case "apply_plugins": {
            const { requestId } = message;
            if (!isRequestId(requestId)) return;
            void session.applyPlugins().then(
              (commands) => send({ type: "plugins_applied", requestId, ok: true, commands }),
              (error: unknown) =>
                send({ type: "plugins_applied", requestId, ok: false, error: String(error) }),
            );
            return;
          }
          case "read_plugins":
            if (!isRequestId(message.requestId) || !dependencies.plugins) return;
            plugins(message.requestId, () => dependencies.plugins!.read(), false);
            return;
          case "install_plugin": {
            const source = pluginSource(message.source);
            if (
              !isRequestId(message.requestId) ||
              !source ||
              !isPluginScope(message.scope) ||
              !dependencies.plugins
            )
              return;
            plugins(message.requestId, () => dependencies.plugins!.install(source, message.scope));
            return;
          }
          case "remove_plugin": {
            const source = pluginSource(message.source);
            if (
              !isRequestId(message.requestId) ||
              !source ||
              !isPluginScope(message.scope) ||
              !dependencies.plugins
            )
              return;
            plugins(message.requestId, () => dependencies.plugins!.remove(source, message.scope));
            return;
          }
          case "update_plugins":
            if (!isRequestId(message.requestId) || !dependencies.plugins) return;
            plugins(message.requestId, () => dependencies.plugins!.update());
            return;
          case "dialog":
            if (typeof message.id !== "string") return;
            session.answerDialog(message.id, message.value ?? null);
            return;
          case "open_write_preview": {
            if (typeof message.id !== "string") return;
            const preview = session.getWritePreview(message.id);
            if (preview) {
              void dependencies.openWritePreview(message.id, preview).catch((error: unknown) => {
                if (alive)
                  dependencies.showInformationMessage(t("无法打开写入预览：{0}", String(error)));
              });
            }
            return;
          }
          case "attach_diagnostic":
            void attachDiagnostic(message);
            return;
          case "attach_selection":
            attachSelection();
            return;
          case "attach_image":
            void attachImage().catch(showError);
            return;
          case "paste_image":
            pasteImage(message);
            return;
          case "image_preview":
            previewImage(message.id);
            return;
          case "copy_code": {
            const { requestId, text } = message;
            if (!isRequestId(requestId) || typeof text !== "string") return;
            void dependencies.writeClipboard(text).then(
              () => send({ type: "copy_code_result", requestId, ok: true }),
              () => send({ type: "copy_code_result", requestId, ok: false }),
            );
            return;
          }
          case "open_workspace_file":
            if (typeof message.path !== "string") return;
            if (!attachments) {
              dependencies.showInformationMessage(t("请先打开一个工作区文件夹。"));
              return;
            }
            void attachments
              .resolveFileLink(message.path)
              .then((location) => {
                if (alive) return dependencies.openFile(location);
              })
              .catch((error: unknown) => {
                if (alive)
                  dependencies.showInformationMessage(t("无法打开文件：{0}", String(error)));
              });
            return;
          case "open_reference":
            openReference(message.id);
            return;
          case "rename_session":
            if (
              typeof message.name === "string" &&
              message.name.trim() &&
              message.sessionId === session.getSnapshot().status.session?.id &&
              typeof message.sessionId === "string"
            ) {
              const name = message.name.trim();
              void session.renameSession(() => Promise.resolve(name));
            }
            return;
          case "pick_command":
            void session.pickCommand(async (commands) => {
              const items = commands.map((command) => ({
                label: command.name,
                description: command.description,
                detail: t(commandScopeText[command.sourceInfo.scope]),
                command,
              }));
              const chosen = await dependencies.showQuickPick(items, {
                placeHolder: t("选择 Pi 的扩展命令"),
                matchOnDescription: true,
              });
              return chosen?.command as AgentCommand | undefined;
            });
            return;
          case "pick_session":
            void session.pickSession(async (loading, signal) => {
              const items = loading.then((sessions) =>
                sessions.length
                  ? sessions.map((item) => ({
                      label: item.name || item.firstMessage || t("未命名会话"),
                      description: item.name ? item.firstMessage : undefined,
                      detail: `${item.id} · ${new Date(item.modified).toLocaleString()}`,
                      session: item,
                    }))
                  : [{ label: t("还没有可恢复的 Pi 会话。") }],
              );
              const chosen = await dependencies.showQuickPick(
                items,
                {
                  placeHolder: t("选择 Pi 会话"),
                  matchOnDescription: true,
                },
                signal,
              );
              return chosen?.session as SessionSummary | undefined;
            });
            return;
          case "new_session":
            void session.newSession(message.reuseEmpty === true);
            return;
          case "return_to_session":
            if (Number.isSafeInteger(message.creationId) && message.creationId > 0)
              void session.returnToSession(message.creationId).catch(showError);
            return;
          case "stop":
            void session.stop();
            return;
          case "open_pi_terminal":
            void session.waitForExit().then(() => dependencies.openPiTerminal());
            return;
          case "connect":
            void session.connect();
            return;
        }
      };

      const dispose = () => {
        if (!alive) return;
        alive = false;
        search?.abort();
        unsubscribe?.();
        unsubscribe = undefined;
      };

      return {
        receive(message: WebviewToHost) {
          if (alive) dispatch(message);
        },
        dispose,
      };
    },
  };
}
