// 侧栏应用：组合会话、记录、设置和输入区，并把用户动作发给宿主。
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import {
  type HostToWebview,
  type SidebarModel,
  type SidebarPluginPackage,
  type SidebarPluginScope,
  type SidebarPluginsSnapshot,
  type WebviewToHost,
} from "../contracts/sidebar";
import { maxImageBytes } from "../shared/reference";
import { t, getLanguage, setLanguage } from "../shared/i18n";
import type { CommandQuery } from "./commandQuery";
import { Composer } from "./composer";
import { ContextMenu } from "./contextMenu";
import { LanguageContext } from "./interfaceLanguage";
import { DialogView } from "./dialogView";
import type { FileReferenceQuery } from "./fileReferenceQuery";
import { ModelPicker } from "./modelPicker";
import { PluginPanel } from "./pluginPanel";
import { PermissionPicker } from "./permissionPicker";
import { SessionPicker } from "./sessionPicker";
import { SettingsView } from "./settingsView";
import { createSidebarState, sidebarReducer } from "./sidebarState";
import { ClipboardWriter } from "./transcript/copyButton";
import { RunActivity } from "./transcript/runActivity";
import { TranscriptView } from "./transcript/transcriptView";
import { createSidebarChannel, type SidebarWebviewApi } from "./useSidebar";

const diagnosticText = {
  timeout: "连接超时：Pi 没有在握手时限内就绪。",
  process_exit: "进程退出：Pi 在握手完成前退出了。",
} as const;

/** 组合侧栏；设置页与对话共用同一份页面状态。 */
export function ChatApp({ api }: { api: SidebarWebviewApi }) {
  const [language, updateLanguage] = useState(getLanguage);
  const [state, dispatch] = useReducer(sidebarReducer, api, (webview) => {
    const saved = webview.getState();
    return createSidebarState(saved?.draft, saved?.referenceScope, saved?.references);
  });
  const [page, setPage] = useState<"chat" | "settings" | "runtime">("chat");
  const [pluginState, setPluginState] = useState<{
    commands?: string[];
    plugins?: SidebarPluginsSnapshot;
    requestId?: string;
    operation?: string;
    error?: string;
  }>({});
  const nextId = useRef(0);
  const copyRequests = useRef(new Map<string, (ok: boolean) => void>());
  const copyCode = useCallback(
    (text: string) => {
      const requestId = crypto.randomUUID();
      return new Promise<boolean>((resolve) => {
        copyRequests.current.set(requestId, resolve);
        api.postMessage({ type: "copy_code", requestId, text });
      });
    },
    [api],
  );
  const { draft, referenceScope, references, fileSearch, commandSearch, pendingPastedImage } =
    state;

  useEffect(
    () =>
      createSidebarChannel(api, (message: HostToWebview) => {
        if (message.type === "interface_language") {
          const active = setLanguage(message.language);
          document.documentElement.lang = active;
          updateLanguage(active);
          return;
        }
        if (message.type === "copy_code_result") {
          copyRequests.current.get(message.requestId)?.(message.ok);
          copyRequests.current.delete(message.requestId);
          return;
        }
        if (message.type === "plugins_applied") {
          setPluginState((current) =>
            current.requestId !== message.requestId
              ? current
              : {
                  plugins: current.plugins,
                  ...(message.ok ? { commands: message.commands } : { error: message.error }),
                },
          );
          return;
        }
        if (message.type !== "plugins_result") {
          dispatch(message);
          return;
        }
        setPluginState((current) => {
          if (current.requestId !== message.requestId) return current;
          return message.ok
            ? { plugins: message.plugins }
            : { ...current, requestId: undefined, operation: undefined, error: message.error };
        });
      }),
    [api],
  );

  useEffect(() => {
    api.setState({ draft, referenceScope, references });
  }, [api, draft, referenceScope, references]);

  useEffect(() => {
    const search = commandSearch ?? fileSearch;
    if (!search || search.items || search.error) return;
    const { requestId, query } = search;
    const request: WebviewToHost =
      "sessionId" in search
        ? { type: "search_commands", requestId, query: query.query, sessionId: search.sessionId }
        : { type: "search_files", requestId, query: query.query, scopeId: search.scopeId };
    const timer = window.setTimeout(() => api.postMessage(request), 150);
    return () => window.clearTimeout(timer);
  }, [api, commandSearch, fileSearch]);

  // 预览只留在页面内存；页面重建后按引用标识向宿主重新取。
  const previewRequests = useRef(new Set<string>());
  useEffect(() => {
    for (const reference of references) {
      if (reference.kind !== "image" || state.imagePreviews[reference.id]) continue;
      if (previewRequests.current.has(reference.id)) continue;
      previewRequests.current.add(reference.id);
      api.postMessage({ type: "image_preview", id: reference.id });
    }
  }, [api, references, state.imagePreviews]);

  const openFile = useCallback(
    (path: string) => api.postMessage({ type: "open_workspace_file", path }),
    [api],
  );
  const send = (message: WebviewToHost) => api.postMessage(message);
  const pickSession = () => send({ type: "pick_session" });
  const requestId = () => `request-${++nextId.current}`;

  const submit = (delivery: "steer" | "follow_up" = "follow_up") => {
    if (state.pendingDiagnostic || state.settingsRequest) return;
    const id = requestId();
    dispatch({ type: "submit", requestId: id });
    // 运行中按当前模式插话或追加，其余情况仍是普通提问。
    const mode = state.status.actions.canEnqueue ? delivery : undefined;
    send({
      type: "prompt",
      requestId: id,
      text: draft,
      referenceIds: references.map(({ id }) => id),
      ...(mode ? { mode } : {}),
    });
  };

  const pasteImages = (images: File[]) => {
    if (pendingPastedImage) return;
    const report = (error: string) => dispatch({ type: "paste_image_error", error });
    if (!referenceScope) return report(t("请先打开 Pi 使用的工作区文件夹。"));
    if (images.length !== 1) return report(t("一次只能粘贴一张图片。"));
    const image = images[0]!;
    if (image.size > maxImageBytes) return report(t("图片超过 5 MiB，请缩小截图后重试。"));

    const id = requestId();
    const retainedImageId = references.find(({ kind }) => kind === "image")?.id;
    dispatch({ type: "paste_image_start", requestId: id, scopeId: referenceScope });
    void image.arrayBuffer().then(
      (bytes) =>
        send({
          type: "paste_image",
          requestId: id,
          scopeId: referenceScope,
          bytes,
          retainedImageId,
        }),
      () =>
        dispatch({
          type: "paste_image_result",
          requestId: id,
          scopeId: referenceScope,
          ok: false,
          error: t("无法读取剪贴板截图，请重新粘贴。"),
        }),
    );
  };

  const searchFiles = (query: FileReferenceQuery) => {
    if (referenceScope)
      dispatch({ type: "file_search", requestId: requestId(), scopeId: referenceScope, query });
  };

  const searchCommands = (query: CommandQuery) => {
    const sessionId = state.status.session?.id;
    if (sessionId) dispatch({ type: "command_search", requestId: requestId(), sessionId, query });
  };

  const closeCandidates = () => dispatch({ type: "close_candidates" });

  const startSetting = () => {
    const id = requestId();
    dispatch({ type: "settings", requestId: id });
    return id;
  };

  const readSettings = () => {
    send({ type: "read_settings", requestId: startSetting() });
  };

  const changeModel = (model: SidebarModel) => {
    send({ type: "set_model", requestId: startSetting(), model });
  };

  const changeLevel = (level: string) => {
    send({ type: "set_thinking_level", requestId: startSetting(), level });
  };

  const startPluginOperation = (operation: string) => {
    const id = requestId();
    setPluginState((current) => ({
      ...current,
      requestId: id,
      operation,
      error: undefined,
    }));
    return id;
  };

  const readPlugins = () => {
    send({ type: "read_plugins", requestId: startPluginOperation(t("读取插件")) });
  };

  const installPlugin = (source: string, scope: SidebarPluginScope) => {
    send({ type: "install_plugin", requestId: startPluginOperation(t("安装插件")), source, scope });
  };

  const removePlugin = (plugin: SidebarPluginPackage) => {
    send({
      type: "remove_plugin",
      requestId: startPluginOperation(t("移除插件")),
      source: plugin.source,
      scope: plugin.scope,
    });
  };

  const updatePlugins = () => {
    send({ type: "update_plugins", requestId: startPluginOperation(t("更新插件")) });
  };

  const newSession = () => {
    document.getElementById("prompt")?.focus();
    send({ type: "new_session", reuseEmpty: true });
  };
  const dialog = state.status.dialog;
  const pendingCreation = state.status.pendingNewSessionId;

  const contextActions = (
    <>
      <ContextMenu>
        <span className="menu-caption">{t("添加到对话")}</span>
        <button
          id="attach"
          className="quiet"
          type="button"
          disabled={!state.status.workspace}
          onClick={() => send({ type: "attach_selection" })}
        >
          {t("编辑器选区")}
        </button>
        <button
          id="attach-diagnostic"
          className="quiet"
          type="button"
          disabled={!referenceScope || Boolean(state.pendingDiagnostic)}
          onClick={() => {
            if (!referenceScope || state.pendingDiagnostic) return;
            const ticket = { requestId: crypto.randomUUID(), scopeId: referenceScope };
            dispatch({ type: "diagnostic_start", ...ticket });
            send({ type: "attach_diagnostic", ...ticket });
          }}
        >
          {t("当前行诊断")}
        </button>
        <button
          id="attach-image"
          className="quiet"
          type="button"
          disabled={!state.status.workspace || Boolean(pendingPastedImage)}
          onClick={() => send({ type: "attach_image" })}
        >
          {t("本地图片")}
        </button>
        <button
          id="command"
          className="quiet"
          type="button"
          disabled={!state.status.actions.canPrompt}
          onClick={() => send({ type: "pick_command" })}
        >
          {t("扩展命令")}
        </button>
      </ContextMenu>
      <PermissionPicker
        status={state.status}
        onOpen={() => send({ type: "open_permissions" })}
        onAnswer={(id, value) => send({ type: "dialog", id, value })}
      />
    </>
  );
  return (
    <>
      {(state.awaitingSnapshot ||
        (state.status.phase === "starting" && !dialog && !state.status.startupDiagnostic)) && (
        <span id="pi-connecting" hidden />
      )}
      {page === "chat" && (
        <SessionPicker
          key={state.status.session?.id}
          status={state.status}
          onPick={pickSession}
          onRename={(name) => {
            if (state.status.session)
              send({ type: "rename_session", sessionId: state.status.session.id, name });
          }}
          onNew={newSession}
        >
          <button
            id="new-session-separate"
            type="button"
            disabled={!state.status.actions.canManageSessions}
            onClick={() => send({ type: "new_session" })}
          >
            {t("新建独立会话")}
          </button>
          <button
            id="settings-open"
            type="button"
            onClick={() => {
              closeCandidates();
              setPage("settings");
              readPlugins();
            }}
          >
            {t("插件与设置")}
          </button>
          <button id="runtime-open" type="button" onClick={() => setPage("runtime")}>
            {t("运行详情")}
          </button>
          <button
            type="button"
            disabled={!state.status.workspace}
            onClick={() => send({ type: "open_pi_terminal" })}
          >
            {t("打开独立 Pi 终端")}
          </button>
        </SessionPicker>
      )}
      {state.status.startupDiagnostic ? (
        <button
          id="open-terminal"
          className="quiet"
          type="button"
          onClick={() => send({ type: "open_pi_terminal" })}
        >
          {t("在 Pi 终端中打开")}
        </button>
      ) : null}
      {state.status.phase === "offline" && state.status.workspace ? (
        <button id="connect" type="button" onClick={() => send({ type: "connect" })}>
          {t("重连")}
        </button>
      ) : null}
      {state.status.startupDiagnostic ? (
        <section id="diagnostic" className="diagnostic" aria-label={t("启动失败")}>
          <strong
            id="diagnostic-kind"
            className="diagnostic-kind"
            data-kind={state.status.startupDiagnostic.kind}
          >
            {t(diagnosticText[state.status.startupDiagnostic.kind])}
          </strong>
          <p id="diagnostic-methods" className="diagnostic-methods">
            {state.status.startupDiagnostic.uiMethods.length
              ? t(
                  "握手期间收到扩展 UI 请求：{0}",
                  state.status.startupDiagnostic.uiMethods.join("、"),
                )
              : ""}
          </p>
          <pre id="diagnostic-stderr" className="diagnostic-stderr">
            {state.status.startupDiagnostic.stderr}
          </pre>
        </section>
      ) : null}
      {page !== "chat" && dialog && (
        <button className="return-review" onClick={() => setPage("chat")}>
          {t("返回处理待答请求")}
        </button>
      )}
      {page === "runtime" ? (
        <section className="runtime-page">
          <header className="settings-heading">
            <button className="quiet" onClick={() => setPage("chat")} aria-label={t("返回对话")}>
              ‹
            </button>
            <h1>{t("运行详情")}</h1>
          </header>
          <dl>
            <dt>{t("工作区")}</dt>
            <dd>{state.status.workspace || t("尚未打开")}</dd>
            <dt>{t("会话")}</dt>
            <dd>{state.status.session?.name || state.status.session?.id || t("尚未连接")}</dd>
            <dt>{t("模型")}</dt>
            <dd>{state.status.model?.id || t("等待 Pi 返回")}</dd>
            {state.status.pluginDisplay?.statuses.map(({ key, text }) => (
              <div key={key}>
                <dt>{key}</dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : page === "settings" ? (
        <SettingsView
          language={language}
          onLanguageChange={(value) => send({ type: "set_interface_language", language: value })}
          plugins={pluginState.plugins}
          error={pluginState.error}
          loading={pluginState.requestId !== undefined}
          operation={pluginState.operation}
          onClose={() => setPage("chat")}
          onRefresh={readPlugins}
          onInstall={installPlugin}
          onRemove={removePlugin}
          canApply={state.status.actions.canManageSessions}
          pending={state.status.pluginsPending}
          commands={pluginState.commands}
          onApply={() =>
            send({ type: "apply_plugins", requestId: startPluginOperation(t("应用插件变更")) })
          }
          onTerminal={state.status.workspace ? () => send({ type: "open_pi_terminal" }) : undefined}
          onUpdate={updatePlugins}
        />
      ) : (
        <>
          <LanguageContext.Provider value={language}>
            <ClipboardWriter.Provider value={copyCode}>
              <TranscriptView
                key={state.entries[0]?.id ?? "empty"}
                entries={state.entries}
                settled={state.status.phase === "idle"}
                onOpenFile={openFile}
                onNewSession={state.status.actions.canManageSessions ? newSession : undefined}
              />
            </ClipboardWriter.Provider>
          </LanguageContext.Provider>
          {state.status.phase === "running" && !dialog && <RunActivity entries={state.entries} />}
          <DialogView
            dialog={
              dialog?.method === "select" && dialog.presentation === "permissions"
                ? undefined
                : dialog
            }
            onOpenWritePreview={(id) => send({ type: "open_write_preview", id })}
            onAnswer={(value) =>
              dialog ? send({ type: "dialog", id: dialog.id, value }) : undefined
            }
          />
          {state.pendingDiagnostic ? (
            <div className="pending-note" role="status">
              {t("正在添加诊断…")}
            </div>
          ) : null}
          {pendingCreation !== undefined && (
            <div id="session-creating">
              <span role="status">{t("正在新建会话，可以先写草稿。")}</span>
              <button
                type="button"
                id="return-to-session"
                title={t("重新连接新建前的会话，保留输入框中的草稿")}
                onClick={() => send({ type: "return_to_session", creationId: pendingCreation })}
              >
                {t("返回原会话")}
              </button>
            </div>
          )}
          <PluginPanel display={state.status.pluginDisplay} placement="aboveEditor" />
          <Composer
            contextActions={contextActions}
            modelPicker={
              <ModelPicker
                key={state.status.session?.id}
                status={state.status}
                candidates={state.candidates}
                busy={Boolean(state.settingsRequest)}
                error={state.settingsError}
                onRead={readSettings}
                onModel={changeModel}
                onLevel={changeLevel}
              />
            }
            draft={draft}
            canSend={
              (state.status.actions.canPrompt || state.status.actions.canEnqueue) &&
              !state.settingsRequest &&
              !state.pendingPrompt &&
              !state.pendingDiagnostic &&
              !pendingPastedImage
            }
            canStop={state.status.actions.canStop}
            canEnqueue={state.status.actions.canEnqueue}
            queue={state.status.queue}
            isPastingImage={Boolean(pendingPastedImage)}
            references={references}
            imagePreviews={state.imagePreviews}
            fileSearch={fileSearch}
            commandSearch={commandSearch}
            commandPrefilled={state.commandPrefilled}
            promptError={state.promptError}
            onDraftChange={(text) => dispatch({ type: "edit", text })}
            onPasteImages={pasteImages}
            onFileQuery={searchFiles}
            onCommandQuery={searchCommands}
            onCloseCandidates={closeCandidates}
            onChooseFile={(requestId, id) => dispatch({ type: "choose_file", requestId, id })}
            onChooseCommand={(requestId, name) =>
              dispatch({ type: "choose_command", requestId, name })
            }
            onOpenReference={(id) => send({ type: "open_reference", id })}
            onRemoveReference={(id) => dispatch({ type: "remove_reference", id })}
            onSubmit={submit}
            onStop={() => send({ type: "stop" })}
          />
          <PluginPanel display={state.status.pluginDisplay} placement="belowEditor" />
        </>
      )}
      {state.status.message ? <div id="status">{state.status.message}</div> : null}
    </>
  );
}
