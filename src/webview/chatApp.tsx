// 侧栏应用：组合会话、记录、设置和输入区，并把用户动作发给宿主。
import { useEffect, useReducer, useRef, useState } from "react";
import type { HostToWebview, SidebarModel, WebviewToHost } from "../contracts/sidebar";
import { Composer } from "./composer";
import { DialogView } from "./dialogView";
import { SessionPicker } from "./sessionPicker";
import { SettingsView } from "./settingsView";
import { createSidebarState, sidebarReducer } from "./sidebarState";
import { TranscriptView } from "./transcriptView";
import { createSidebarChannel, type SidebarWebviewApi } from "./useSidebar";

const diagnosticText = {
  timeout: "连接超时：Pi 没有在握手时限内就绪。",
  process_exit: "进程退出：Pi 在握手完成前退出了。",
} as const;

/** 组合侧栏；设置页与对话共用同一份页面状态。 */
export function ChatApp({ api }: { api: SidebarWebviewApi }) {
  const [state, dispatch] = useReducer(
    sidebarReducer,
    api.getState()?.draft ?? "",
    createSidebarState,
  );
  const [showSettings, setShowSettings] = useState(false);
  const [pendingSetting, setPendingSetting] = useState<string | undefined>();
  const nextId = useRef(0);
  const dispatchRef = useRef(dispatch);
  dispatchRef.current = dispatch;

  useEffect(() => {
    const channel = createSidebarChannel(api, (message: HostToWebview) =>
      dispatchRef.current(message),
    );
    // 重开侧栏时把上次保存的草稿交回页面状态。
    if (channel.draft) dispatchRef.current({ type: "edit", text: channel.draft });
    return () => channel.dispose();
  }, [api]);

  useEffect(() => {
    api.setState({ draft: state.draft });
  }, [api, state.draft]);

  const send = (message: WebviewToHost) => api.postMessage(message);
  const requestId = () => `request-${++nextId.current}`;

  const submit = () => {
    const id = requestId();
    dispatch({ type: "submit", requestId: id });
    send({ type: "prompt", requestId: id, text: state.draft });
  };

  const startSetting = (label: string) => {
    const id = requestId();
    dispatch({ type: "settings", requestId: id });
    setPendingSetting(label);
    return id;
  };

  const readSettings = () => {
    send({ type: "read_settings", requestId: startSetting("设置") });
  };

  const changeModel = (model: SidebarModel) => {
    const label = `${model.provider}/${model.id}`;
    send({ type: "set_model", requestId: startSetting(label), model });
  };

  const changeLevel = (level: string) => {
    send({ type: "set_thinking_level", requestId: startSetting(level), level });
  };

  // 候选或错误到达说明本次设置结算了，解除等待状态。
  useEffect(() => {
    if (state.candidates || state.settingsError) setPendingSetting(undefined);
  }, [state.candidates, state.settingsError]);

  const dialog = state.status.dialog;

  return (
    <>
      <SessionPicker
        status={state.status}
        onPick={() => send({ type: "pick_session" })}
        onRename={() => send({ type: "rename_session" })}
        onNew={() => send({ type: "new_session" })}
      />
      <div className="toolbar">
        <button
          id="settings-open"
          className="quiet"
          type="button"
          onClick={() => {
            setShowSettings(true);
            readSettings();
          }}
        >
          Settings
        </button>
        <button
          id="attach"
          className="quiet"
          type="button"
          disabled={!state.status.workspace}
          onClick={() => send({ type: "attach_selection" })}
        >
          ＋ 选区
        </button>
        <button
          id="command"
          className="quiet"
          type="button"
          disabled={!state.status.actions.canPrompt}
          onClick={() => send({ type: "pick_command" })}
        >
          ＋ 命令
        </button>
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
      </div>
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
          status={state.status}
          candidates={state.candidates}
          error={state.settingsError}
          loading={pendingSetting !== undefined}
          pending={pendingSetting}
          onClose={() => setShowSettings(false)}
          onModel={changeModel}
          onThinkingLevel={changeLevel}
        />
      ) : (
        <>
          <TranscriptView entries={state.entries} />
          <DialogView
            dialog={dialog}
            onOpenWritePreview={(id) => send({ type: "open_write_preview", id })}
            onAnswer={(value) =>
              dialog ? send({ type: "dialog", id: dialog.id, value }) : undefined
            }
          />
          <Composer
            draft={state.draft}
            canSend={state.status.actions.canPrompt}
            canStop={state.status.actions.canStop}
            onDraftChange={(text) => dispatch({ type: "edit", text })}
            onSubmit={submit}
            onStop={() => send({ type: "stop" })}
          />
        </>
      )}
      {state.status.message ? <div id="status">{state.status.message}</div> : null}
    </>
  );
}
