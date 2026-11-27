// 权限选择器：在输入区显示所选模式与 Pi 实际生效的模式。
import type { SidebarPermissionMode, SidebarStatus } from "../contracts/sidebar";

const labels: Record<SidebarPermissionMode, string> = {
  read_only: "只读工具",
  confirm: "改动前确认",
  auto: "自动执行",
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
  return (
    <div className="permission-picker">
      <label htmlFor="permission-mode">工具权限</label>
      <select
        id="permission-mode"
        value={selected}
        disabled={!status.actions.canChangeSettings}
        onChange={(event) => onChange(event.target.value as SidebarPermissionMode)}
      >
        <option value="read_only">只读工具</option>
        <option value="confirm">改动前确认</option>
        <option value="auto">自动执行</option>
      </select>
      <output id="permission-applied" data-mode={applied ?? ""} aria-live="polite">
        {applied
          ? `当前：${labels[applied]}`
          : status.phase === "starting"
            ? "正在应用…"
            : "未生效"}
      </output>
    </div>
  );
}
