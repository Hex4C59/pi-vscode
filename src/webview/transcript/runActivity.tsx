// 运行提示：在输入框上方显示当前工具或正在生成的回复。
import { t } from "../../shared/i18n";
import type { SidebarEntry } from "../../contracts/sidebar";
import { stepTitle } from "./executionSteps";

function activityLabel(entries: SidebarEntry[]) {
  for (let index = entries.length - 1; index >= 0; index--) {
    const entry = entries[index];
    if (entry.kind === "user") break;
    if (entry.kind === "tool" && entry.status === "running") {
      const { verb, target } = stepTitle(entry);
      return target ? `${verb} · ${target}` : verb;
    }
  }
  return t("Pi 正在回复…");
}

/** 记录区滚动或工具组收起时，仍能看见当前进度。 */
export function RunActivity({ entries }: { entries: SidebarEntry[] }) {
  const label = activityLabel(entries);
  return (
    <div id="run-activity" role="status">
      <span className="activity-spinner" aria-hidden="true" />
      <span className="activity-label" title={label}>
        {label}
      </span>
    </div>
  );
}
