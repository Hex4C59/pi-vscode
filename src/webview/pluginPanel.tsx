// 插件显示区：将 Pi 的状态和文本组件按指定位置渲染为普通文本。
import { t } from "../shared/i18n";
import type { PluginDisplay } from "../contracts/sidebar";

export function PluginPanel({
  display,
  placement,
}: {
  display?: PluginDisplay;
  placement: "aboveEditor" | "belowEditor";
}) {
  if (!display) return null;
  const widgets = display.widgets.filter((widget) => widget.placement === placement);
  const statuses =
    placement === "aboveEditor"
      ? display.statuses.filter(({ key }) => key !== "permissions" && key !== "sandbox")
      : [];
  if (!widgets.length && !statuses.length) return null;
  return (
    <aside className="plugin-display" aria-label={t("插件信息")}>
      {statuses.map(({ key, text }) => (
        <div key={key}>{text}</div>
      ))}
      {widgets.map(({ key, lines }) => (
        <div key={key}>{lines.join("\n")}</div>
      ))}
    </aside>
  );
}
