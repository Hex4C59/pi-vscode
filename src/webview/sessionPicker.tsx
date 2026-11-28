// 会话栏：通过会话名称打开历史，右侧提供会话操作和设置。
import type { ReactNode } from "react";
import type { SidebarStatus } from "../contracts/sidebar";

export type SessionPickerProps = {
  status: SidebarStatus;
  onPick(): void;
  onRename(): void;
  onNew(): void;
  children?: ReactNode;
};

/** 在标题提示中保留工作区和完整会话 ID。 */
export function SessionPicker({ status, onPick, onRename, onNew, children }: SessionPickerProps) {
  const session = status.session;
  const canManage = Boolean(session) && status.actions.canManageSessions;
  const name = session?.name || "未命名会话";
  return (
    <header className="session-bar">
      <button
        id="session"
        className="quiet session"
        type="button"
        disabled={!canManage}
        title={session ? `${name}\n${status.workspace}\n${session.id}` : "尚未连接 Pi"}
        aria-label={`会话历史 · ${name}`}
        data-session-id={session?.id ?? ""}
        data-session-name={session?.name ?? ""}
        onClick={onPick}
      >
        <span className="icon i-clock" aria-hidden="true" />
        <span id="session-name">{session ? name : "未连接"}</span>
        <span className="icon i-chevron" aria-hidden="true" />
      </button>
      <div className="session-actions">
        <button
          id="rename-session"
          className="quiet rename"
          type="button"
          disabled={!canManage}
          onClick={onRename}
        >
          改名
        </button>
        <button
          id="new-session"
          className="quiet icon-button"
          type="button"
          disabled={!canManage}
          onClick={onNew}
          aria-label="新建会话"
          title="新建会话"
        >
          <span className="icon i-plus" aria-hidden="true" />
        </button>
        {children}
      </div>
    </header>
  );
}
