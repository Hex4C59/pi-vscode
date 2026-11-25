// 会话控件：顶部显示标题与会话 ID，新建、选择和改名都交给宿主。
import type { SidebarSession, SidebarStatus } from "../contracts/sidebar";

export type SessionPickerProps = {
  status: SidebarStatus;
  onPick(): void;
  onRename(): void;
  onNew(): void;
};

/** 标题与 ID 来自 Pi 确认的会话，操作可用性由会话决定。 */
export function SessionPicker({ status, onPick, onRename, onNew }: SessionPickerProps) {
  const session: SidebarSession | undefined = status.session;
  const canManage = status.actions.canManageSessions;
  const name = session?.name || "未命名会话";
  return (
    <header className="toolbar">
      <button
        id="session"
        className="session"
        type="button"
        disabled={!session || !canManage}
        title={session ? `${name}\n${session.id}` : "尚未连接 Pi"}
        data-session-id={session?.id ?? ""}
        data-session-name={session?.name ?? ""}
        onClick={onPick}
      >
        <span id="session-name">{session ? name : "未连接"}</span>
        <span id="session-id" className="session-id" hidden={!session}>
          {session?.id}
        </span>
      </button>
      <button
        id="rename-session"
        className="quiet"
        type="button"
        disabled={!session || !canManage}
        onClick={onRename}
      >
        改名
      </button>
      <button
        id="new-session"
        className="quiet"
        type="button"
        disabled={!session || !canManage}
        onClick={onNew}
      >
        ＋ 新会话
      </button>
      <span id="workspace" className="workspace" title={status.workspace}>
        {status.workspace ?? "未打开工作区"}
      </span>
    </header>
  );
}
