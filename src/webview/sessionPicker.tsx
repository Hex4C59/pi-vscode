// 会话顶栏：在标题位置改名，通过更多菜单打开工作区操作。
import { t } from "../shared/i18n";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { SidebarStatus } from "../contracts/sidebar";

export function SessionPicker({
  status,
  onPick,
  onRename,
  onNew,
  children,
}: {
  status: SidebarStatus;
  onPick(): void;
  onRename(name: string): void;
  onNew(): void;
  children?: ReactNode;
}) {
  const [name, setName] = useState<string>();
  const field = useRef<HTMLInputElement>(null);
  const history = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLElement>(null);
  const session = status.session;
  const enabled = !!session && status.actions.canManageSessions;
  const editing = name !== undefined && enabled;
  const title = session?.name || (session ? t("未命名会话") : t("未连接"));
  useEffect(() => {
    if (editing) {
      field.current?.focus();
      field.current?.select();
    } else setName(undefined);
  }, [editing]);
  function end(restore = true) {
    setName(undefined);
    if (restore) requestAnimationFrame(() => history.current?.focus());
  }
  function save() {
    if (name?.trim()) {
      onRename(name.trim());
      end();
    }
  }
  return (
    <header className="session-bar">
      <button
        hidden={editing}
        ref={history}
        id="session"
        className="quiet session"
        type="button"
        disabled={!enabled}
        title={`${title}\n${status.workspace ?? ""}`}
        aria-label={t("会话历史 · {0}", title)}
        data-session-id={session?.id ?? ""}
        data-session-name={session?.name ?? ""}
        onClick={onPick}
      >
        <span className="icon i-back" aria-hidden="true" />
        <span className="session-brand" aria-hidden="true">
          Pi ·
        </span>
        <span id="session-name">{title}</span>
      </button>
      {editing && (
        <div
          className="inline-rename"
          role="group"
          aria-label={t("重命名会话")}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) end(false);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === "Escape") {
              e.preventDefault();
              end();
            } else if (e.key === "Enter" && e.target === field.current) {
              e.preventDefault();
              save();
            }
          }}
        >
          <input
            id="rename-title"
            aria-label={t("会话名称")}
            ref={field}
            value={name}
            onChange={(e) => setName(e.currentTarget.value)}
          />
          <button
            id="rename-save"
            type="button"
            aria-label={t("保存名称")}
            disabled={!name.trim()}
            onClick={save}
          >
            ✓
          </button>
          <button id="rename-cancel" type="button" aria-label={t("取消改名")} onClick={() => end()}>
            ×
          </button>
        </div>
      )}
      <div className="session-actions" hidden={editing}>
        <button
          id="new-session"
          className="quiet icon-button"
          type="button"
          disabled={!enabled}
          onClick={onNew}
          aria-label={t("新建会话")}
          title={t("新建会话")}
        >
          <span className="icon i-plus" aria-hidden="true" />
        </button>
        <button
          id="session-more"
          className="quiet icon-button"
          type="button"
          popoverTarget="session-menu"
          aria-label={t("更多操作")}
          title={t("更多操作")}
        >
          <span className="panel-glyph" aria-hidden="true" />
        </button>
      </div>
      <nav
        ref={menu}
        id="session-menu"
        popover="auto"
        aria-label={t("会话操作")}
        onClick={() => menu.current?.hidePopover()}
      >
        <button
          id="rename-session"
          type="button"
          disabled={!enabled}
          onClick={() => setName(session?.name ?? "")}
        >
          {t("重命名会话")}
        </button>
        {children}
      </nav>
    </header>
  );
}
