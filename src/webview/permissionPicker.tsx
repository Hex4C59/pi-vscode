// 权限菜单：按 Pi 返回的顺序呈现模式，将原始选项交回应答通道。
import { useLayoutEffect, useRef } from "react";
import type { SidebarDialog, SidebarStatus } from "../contracts/sidebar";
import { t, type MessageKey } from "../shared/i18n";

const modeInfo: Record<string, { icon: string; title: MessageKey; detail: MessageKey }> = {
  ask: { icon: "hand", title: "逐次询问", detail: "需要批准时，先由你审阅工具操作。" },
  plan: { icon: "list-checks", title: "计划模式", detail: "先调查任务并拟定计划，供你审阅。" },
  navigator: { icon: "compass", title: "调查导航", detail: "允许调查和分析，限制直接实现任务。" },
  learner: { icon: "book-open", title: "学习模式", detail: "分步引导，由你完成练习。" },
  auto: { icon: "sparkles", title: "自动审查", detail: "由审批模型评估工具调用的风险和用途。" },
  full: { icon: "shield-alert", title: "完全放行", detail: "权限插件直接放行工具调用。" },
};

type MenuRequest = Extract<SidebarDialog, { method: "select" }>;
type Answer = (id: string, value: string | null) => void;

function ModeMenu({
  request,
  current,
  onAnswer,
}: {
  request: MenuRequest;
  current?: string;
  onAnswer: Answer;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const answered = useRef(false);
  const choose = (value: string | null) => {
    if (answered.current) return;
    answered.current = true;
    onAnswer(request.id, value);
  };
  useLayoutEffect(() => {
    const el = panel.current!;
    el.showPopover();
    (
      el.querySelector<HTMLButtonElement>('[aria-checked="true"]') ??
      el.querySelector<HTMLButtonElement>("button")
    )?.focus();
  }, []);
  return (
    <div
      id="permission-menu"
      ref={panel}
      popover="auto"
      role="menu"
      aria-labelledby="permission-heading"
      onToggle={(event) => {
        if (event.newState === "closed") choose(null);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          choose(null);
          return;
        }
        const rows = Array.from(event.currentTarget.querySelectorAll("button"));
        const index = rows.indexOf(document.activeElement as HTMLButtonElement);
        const next: Record<string, number> = {
          ArrowDown: (index + 1) % rows.length,
          ArrowUp: (index - 1 + rows.length) % rows.length,
          Home: 0,
          End: rows.length - 1,
        };
        if (Object.hasOwn(next, event.key)) {
          event.preventDefault();
          rows[next[event.key]]?.focus();
        }
      }}
    >
      <div id="permission-heading">{t("选择 Pi 的权限模式")}</div>
      {request.options.map((value) => {
        const info = Object.hasOwn(modeInfo, value) ? modeInfo[value] : undefined;
        const selected = value === current;
        return (
          <button
            key={value}
            type="button"
            role="menuitemradio"
            aria-checked={selected}
            data-mode={value}
            tabIndex={selected ? 0 : -1}
            onClick={() => choose(value)}
          >
            <span
              className={`icon mode-icon mode-${info?.icon ?? "settings"}`}
              aria-hidden="true"
            />
            <span className="mode-copy">
              <span className="mode-title">{info ? t(info.title) : value}</span>
              {info && <span className="mode-detail">{t(info.detail)}</span>}
            </span>
            {selected && <span className="icon mode-check" aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}

/** 模式的可用性和选中值均由当前 Pi 会话决定。 */
export function PermissionPicker({
  status,
  onOpen,
  onAnswer,
}: {
  status: SidebarStatus;
  onOpen(): void;
  onAnswer: Answer;
}) {
  if (!status.hasPermissionsCommand) return null;
  const request =
    status.dialog?.method === "select" && status.dialog.presentation === "permissions"
      ? status.dialog
      : undefined;
  const reported = status.pluginDisplay?.statuses.find(({ key }) => key === "permissions")?.text;
  const current = reported?.replace(/^Permissions: /, "");
  // Pi 的选择标题会包含当前可见模式，例如独立计划工作流中的 plan。
  const selected = request?.title.match(/\(current: ([^)]+)\)$/)?.[1] ?? current;
  const label = current || t("工具权限");
  return (
    <>
      <button
        id="permission-mode"
        className="quiet"
        type="button"
        disabled={!request && !status.actions.canChangeSettings}
        title={reported || t("工具权限")}
        aria-label={t("工具权限，{0}", label)}
        aria-haspopup="menu"
        aria-expanded={Boolean(request)}
        aria-controls={request ? "permission-menu" : undefined}
        onClick={() => (request ? onAnswer(request.id, null) : onOpen())}
      >
        <span className="icon i-shield" aria-hidden="true" />
        <span className="permission-label">{label}</span>
        <span className="icon i-chevron" aria-hidden="true" />
      </button>
      {request && (
        <ModeMenu key={request.id} request={request} current={selected} onAnswer={onAnswer} />
      )}
    </>
  );
}
