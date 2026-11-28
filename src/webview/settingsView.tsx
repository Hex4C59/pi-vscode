// 设置页：显示 Pi 确认的模型与推理档位，候选随当前会话与模型刷新。
import type { SidebarModel, SidebarSettingsCandidates, SidebarStatus } from "../contracts/sidebar";

export type SettingsViewProps = {
  status: SidebarStatus;
  candidates?: SidebarSettingsCandidates;
  error?: string;
  loading: boolean;
  /** 提交中的选择单独显示等待，不覆盖 Pi 确认值。 */
  pending?: string;
  onClose(): void;
  onModel(model: SidebarModel): void;
  onThinkingLevel(level: string): void;
};

/** 模型与档位下拉框的显示文本；option 值用 JSON，页面契约据此配对。 */
const modelText = (model: { provider: string; id: string }) => `${model.provider}/${model.id}`;
// 固定字段顺序，避免同一个模型因键序不同生成两个 option 值。
const modelValue = (model: { provider: string; id: string }) =>
  JSON.stringify({ provider: model.provider, id: model.id });

/** 设置页只在会话空闲时开放修改。 */
export function SettingsView({
  status,
  candidates,
  error,
  loading,
  pending,
  onClose,
  onModel,
  onThinkingLevel,
}: SettingsViewProps) {
  const confirmed = status.model;
  const enabled = status.actions.canChangeSettings && !loading && !pending;
  return (
    <section id="settings" aria-label="设置">
      <header className="settings-heading">
        <button
          id="settings-back"
          className="quiet icon-button"
          type="button"
          onClick={onClose}
          title="返回对话"
          aria-label="返回对话"
        >
          <span className="icon i-back" aria-hidden="true" />
        </button>
        <h1>设置</h1>
      </header>
      <div className="settings-body">
        <div id="settings-loading" hidden={!loading && !pending}>
          {pending ? `正在应用 ${pending}…` : "正在读取设置…"}
        </div>
        <p id="settings-error" className="error" hidden={!error}>
          {error}
        </p>
        <div className="settings-current">
          当前模型：
          <output
            id="settings-model"
            data-provider={confirmed?.provider ?? ""}
            data-model-id={confirmed?.id ?? ""}
          >
            {confirmed ? modelText(confirmed) : "—"}
          </output>
        </div>
        <label>
          模型
          <select
            id="settings-model-select"
            value={confirmed ? modelValue(confirmed) : ""}
            disabled={!enabled}
            onChange={(event) => {
              if (!event.target.value) return;
              onModel(JSON.parse(event.target.value) as SidebarModel);
            }}
          >
            <option value="">选择模型</option>
            {(candidates?.models ?? []).map((model) => (
              <option key={modelValue(model)} value={modelValue(model)}>
                {modelText(model)}
              </option>
            ))}
          </select>
        </label>
        <div className="settings-current">
          当前推理档位：
          <output id="settings-thinking-level">{status.thinkingLevel || "—"}</output>
        </div>
        <label>
          推理档位
          <select
            id="settings-thinking-select"
            value={status.thinkingLevel ?? ""}
            disabled={!enabled}
            onChange={(event) => onThinkingLevel(event.target.value)}
          >
            <option value="">选择档位</option>
            {(candidates?.thinkingLevels ?? []).map((level) => (
              <option key={level} value={level}>
                {level}
              </option>
            ))}
          </select>
        </label>
      </div>
    </section>
  );
}
