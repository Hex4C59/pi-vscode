// 权限选择器：在输入区选择工具权限，显示 Pi 实际生效的模式。
import { useEffect, useRef, type KeyboardEvent } from "react";
import type { SidebarPermissionMode, SidebarStatus } from "../contracts/sidebar";

const modes = ["read_only", "confirm", "auto"] as const;
const options: Record<SidebarPermissionMode, { label: string; detail: string }> = {
  read_only: { label: "只读工具", detail: "仅允许内置的读取和搜索工具" },
  confirm: { label: "改动前确认", detail: "写文件、运行命令或扩展工具前询问" },
  auto: { label: "自动执行", detail: "允许工具直接执行，包括写入和命令" },
};

/** 权限只能在会话空闲时修改，启动期间单独显示应用进度。 */
export function PermissionPicker({
  status,
  onChange,
}: {
  status: SidebarStatus;
  onChange(mode: SidebarPermissionMode): void;
}) {
  const { selected, applied } = status.permissions;
  const enabled = status.actions.canChangeSettings;
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!enabled) panel.current?.hidePopover();
  }, [enabled]);

  const close = () => {
    panel.current!.hidePopover();
    trigger.current!.focus();
  };
  const navigate = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next: Record<string, number> = {
      ArrowDown: (index + 1) % modes.length,
      ArrowUp: (index + modes.length - 1) % modes.length,
      Home: 0,
      End: modes.length - 1,
    };
    if (event.key in next) {
      event.preventDefault();
      panel.current!.querySelectorAll("button")[next[event.key]].focus();
    }
  };
  return (
    <div className="permission-picker">
      <button
        type="button"
        id="permission-mode"
        className="quiet"
        ref={trigger}
        popoverTarget="permission-menu"
        aria-haspopup="menu"
        aria-label={`工具权限，${options[selected].label}`}
        title="工具权限"
        disabled={!enabled}
      >
        <span className="icon i-shield" aria-hidden="true" />
        {options[selected].label}
        <span className="icon i-chevron" aria-hidden="true" />
      </button>
      <div
        id="permission-menu"
        ref={panel}
        popover="auto"
        role="menu"
        aria-labelledby="permission-heading"
        onToggle={(event) => {
          if (event.newState === "open")
            panel.current!.querySelector<HTMLButtonElement>('[aria-checked="true"]')!.focus();
        }}
        onBlur={(event) => {
          if (
            event.relatedTarget &&
            !event.currentTarget.contains(event.relatedTarget) &&
            event.relatedTarget !== trigger.current
          )
            panel.current!.hidePopover();
        }}
      >
        <div id="permission-heading">工具权限</div>
        {modes.map((mode, index) => (
          <button
            type="button"
            role="menuitemradio"
            aria-checked={mode === selected}
            tabIndex={-1}
            data-mode={mode}
            key={mode}
            disabled={!enabled}
            onKeyDown={(event) => navigate(event, index)}
            onClick={() => {
              close();
              if (mode !== selected) onChange(mode);
            }}
          >
            <strong>{options[mode].label}</strong>
            <small>{options[mode].detail}</small>
            {mode === selected && (
              <span className="permission-check" aria-hidden="true">
                ✓
              </span>
            )}
          </button>
        ))}
      </div>
      <output
        id="permission-applied"
        data-mode={applied ?? ""}
        className={applied === selected ? "sr-only" : "permission-progress"}
        aria-live="polite"
      >
        {applied
          ? `当前：${options[applied].label}`
          : status.phase === "starting"
            ? "正在应用…"
            : "未生效"}
      </output>
    </div>
  );
}
