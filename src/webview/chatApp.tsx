// 侧栏应用：组合会话、记录、设置和输入区，并把用户动作发给宿主。
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import {
  maxImageBytes,
  type HostToWebview,
  type SidebarModel,
  type SidebarPluginPackage,
  type SidebarPluginScope,
  type SidebarPluginsSnapshot,
  type WebviewToHost,
} from "../contracts/sidebar";
import type { CommandQuery } from "./commandQuery";
import { Composer } from "./composer";
import { ContextMenu } from "./contextMenu";
import { DialogView } from "./dialogView";
import type { FileReferenceQuery } from "./fileReferenceQuery";
import { ModelPicker } from "./modelPicker";
import { PermissionPicker } from "./permissionPicker";
import { SessionPicker } from "./sessionPicker";
import { SettingsView } from "./settingsView";
import { createSidebarState, sidebarReducer } from "./sidebarState";
import { RunActivity } from "./transcript/runActivity";
import { TranscriptView } from "./transcript/transcriptView";
import { createSidebarChannel, type SidebarWebviewApi } from "./useSidebar";

const diagnosticText = {
  timeout: "连接超时：Pi 没有在握手时限内就绪。",
  process_exit: "进程退出：Pi 在握手完成前退出了。",
} as const;

/** 组合侧栏；设置页与对话共用同一份页面状态。 */
export function ChatApp({ api }: { api: SidebarWebviewApi }) {
  const [state, dispatch] = useReducer(sidebarReducer, api, (webview) => {
    const saved = webview.getState();
    return createSidebarState(saved?.draft, saved?.referenceScope, saved?.references);
  });
  const [showSettings, setShowSettings] = useState(false);
  const [pluginState, setPluginState] = useState<{
    plugins?: SidebarPluginsSnapshot;
    requestId?: string;
    operation?: string;
    error?: string;
  }>({});
  const [queueMode, setQueueMode] = useState<"steer" | "follow_up">("steer");
  const nextId = useRef(0);
  const { draft, referenceScope, references, fileSearch, commandSearch, pendingPastedImage } =
    state;

  useEffect(
    () =>
      createSidebarChannel(api, (message: HostToWebview) => {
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
  const requestId = () => `request-${++nextId.current}`;

  const submit = () => {
    if (state.pendingDiagnostic || state.settingsRequest) return;
    const id = requestId();
    dispatch({ type: "submit", requestId: id });
    // 运行中按当前模式插话或追加，其余情况仍是普通提问。
    const mode = state.status.actions.canEnqueue ? queueMode : undefined;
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
    if (!referenceScope) return report("请先打开 Pi 使用的工作区文件夹。");
    if (images.length !== 1) return report("一次只能粘贴一张图片。");
    const image = images[0]!;
    if (image.size > maxImageBytes) return report("图片超过 5 MiB，请缩小截图后重试。");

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
          error: "无法读取剪贴板截图，请重新粘贴。",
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
    send({ type: "read_plugins", requestId: startPluginOperation("读取插件") });
  };

  const installPlugin = (source: string, scope: SidebarPluginScope) => {
    send({ type: "install_plugin", requestId: startPluginOperation("安装插件"), source, scope });
  };

  const removePlugin = (plugin: SidebarPluginPackage) => {
    send({
      type: "remove_plugin",
      requestId: startPluginOperation("移除插件"),
      source: plugin.source,
      scope: plugin.scope,
    });
  };

  const updatePlugins = () => {
    send({ type: "update_plugins", requestId: startPluginOperation("更新插件") });
  };

  const dialog = state.status.dialog;

  const contextActions = (
    <ContextMenu>
      <span className="menu-caption">添加到对话</span>
      <button
        id="attach"
        className="quiet"
        type="button"
        disabled={!state.status.workspace}
        onClick={() => send({ type: "attach_selection" })}
      >
        编辑器选区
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
        当前行诊断
      </button>
      <button
        id="attach-image"
        className="quiet"
        type="button"
        disabled={!state.status.workspace || Boolean(pendingPastedImage)}
        onClick={() => send({ type: "attach_image" })}
      >
        本地图片
      </button>
      <button
        id="command"
        className="quiet"
        type="button"
        disabled={!state.status.actions.canPrompt}
        onClick={() => send({ type: "pick_command" })}
      >
        扩展命令
      </button>
    </ContextMenu>
  );
  return (
    <>
      {(state.awaitingSnapshot ||
        (state.status.phase === "starting" && !dialog && !state.status.startupDiagnostic)) && (
        <span id="pi-connecting" hidden />
      )}
      {!showSettings && (
        <SessionPicker
          status={state.status}
          onPick={() => send({ type: "pick_session" })}
          onRename={() => send({ type: "rename_session" })}
          onNew={() => send({ type: "new_session" })}
        >
          <button
            id="settings-open"
            type="button"
            className="quiet icon-button"
            aria-label="设置"
            title="设置"
            onClick={() => {
              closeCandidates();
              setShowSettings(true);
              readPlugins();
            }}
          >
            <span className="icon i-settings" aria-hidden="true" />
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
          在 Pi 终端中打开
        </button>
      ) : null}
      {state.status.phase === "offline" && state.status.workspace ? (
        <button id="connect" type="button" onClick={() => send({ type: "connect" })}>
          重连
        </button>
      ) : null}
      {state.status.startupDiagnostic ? (
        <section id="diagnostic" className="diagnostic" aria-label="启动失败">
          <strong
            id="diagnostic-kind"
            className="diagnostic-kind"
            data-kind={state.status.startupDiagnostic.kind}
          >
            {diagnosticText[state.status.startupDiagnostic.kind]}
          </strong>
          <p id="diagnostic-methods" className="diagnostic-methods">
            {state.status.startupDiagnostic.uiMethods.length
              ? `握手期间收到扩展 UI 请求：${state.status.startupDiagnostic.uiMethods.join("、")}`
              : ""}
          </p>
          <pre id="diagnostic-stderr" className="diagnostic-stderr">
            {state.status.startupDiagnostic.stderr}
          </pre>
        </section>
      ) : null}
      {showSettings ? (
        <SettingsView
          plugins={pluginState.plugins}
          error={pluginState.error}
          loading={pluginState.requestId !== undefined}
          operation={pluginState.operation}
          onClose={() => setShowSettings(false)}
          onRefresh={readPlugins}
          onInstall={installPlugin}
          onRemove={removePlugin}
          onUpdate={updatePlugins}
        />
      ) : (
        <>
          <TranscriptView
            key={state.entries[0]?.id ?? "empty"}
            entries={state.entries}
            onOpenFile={openFile}
          />
          {state.status.phase === "running" && !dialog && <RunActivity entries={state.entries} />}
          <DialogView
            dialog={dialog}
            onOpenWritePreview={(id) => send({ type: "open_write_preview", id })}
            onAnswer={(value) =>
              dialog ? send({ type: "dialog", id: dialog.id, value }) : undefined
            }
          />
          {state.pendingDiagnostic ? (
            <div className="pending-note" role="status">
              正在添加诊断…
            </div>
          ) : null}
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
            permission={
              <PermissionPicker
                status={state.status}
                onChange={(mode) => send({ type: "set_permission_mode", mode })}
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
            queueMode={queueMode}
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
            onQueueMode={setQueueMode}
            onSubmit={submit}
            onStop={() => send({ type: "stop" })}
          />
        </>
      )}
      {state.status.message ? <div id="status">{state.status.message}</div> : null}
    </>
  );
}
