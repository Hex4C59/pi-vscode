// 模型弹窗：从模型标题展开候选，拖动三色滑块选择当前会话的推理强度。
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import type { SidebarModel, SidebarSettingsCandidates, SidebarStatus } from "../contracts/sidebar";

type Props = {
  status: SidebarStatus;
  candidates?: SidebarSettingsCandidates;
  busy: boolean;
  error?: string;
  onRead(): void;
  onModel(model: SidebarModel): void;
  onLevel(level: string): void;
};
const labels: Record<string, string> = {
  off: "关闭",
  minimal: "最低",
  low: "低",
  medium: "中",
  high: "高",
  xhigh: "最高",
  max: "最大",
};
const levelLabel = (level?: string) => (level ? (labels[level] ?? level) : "—");
const modelLabel = (id: string) =>
  id
    .split(/([\s-])/)
    .map((word) =>
      word.toLowerCase() === "gpt" ? "GPT" : word.replace(/^[a-z]/, (c) => c.toUpperCase()),
    )
    .join("");

/** 拖动期间只预览，原生 change 在松手时把档位提交给 Pi。 */
function EffortSlider({
  levels,
  current,
  disabled,
  onLevel,
}: {
  levels: string[];
  current?: string;
  disabled: boolean;
  onLevel(level: string): void;
}) {
  const slider = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<number>();
  const [dragging, setDragging] = useState(false);
  const max = Math.max(0, levels.length - 1);
  const value = Math.min(max, preview ?? Math.max(0, levels.indexOf(current ?? "")));
  const commit = (index: number) => {
    setPreview(undefined);
    const level = levels[index];
    if (!disabled && level && level !== current) onLevel(level);
  };
  useEffect(() => {
    const el = slider.current!;
    const change = () => commit(Math.round(el.valueAsNumber));
    el.addEventListener("change", change);
    return () => el.removeEventListener("change", change);
  });
  const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const index = Math.round(value);
    const positions: Record<string, number> = {
      ArrowLeft: index - 1,
      ArrowDown: index - 1,
      PageDown: index - 1,
      ArrowRight: index + 1,
      ArrowUp: index + 1,
      PageUp: index + 1,
      Home: 0,
      End: max,
    };
    const next = positions[event.key];
    if (next === undefined) return;
    event.preventDefault();
    commit(Math.min(max, Math.max(0, next)));
  };
  const label = levelLabel(levels[Math.round(value)] ?? current);
  return (
    <>
      <strong className="thinking-current">{label}</strong>
      <div
        className="thinking-control"
        style={{ "--effort-position": max ? value / max : 0 } as CSSProperties}
        data-maximum={max > 0 && value >= max - 0.001}
        data-dragging={dragging}
        data-disabled={disabled || !max}
      >
        <div className="thinking-control__track" aria-hidden="true">
          <div className="thinking-control__fill" />
          {levels.map((level, i) => (
            <i
              key={level}
              className="thinking-control__stop"
              style={{ "--stop-position": max ? i / max : 0 } as CSSProperties}
            />
          ))}
        </div>
        <div className="thinking-control__thumb" aria-hidden="true" />
        <input
          ref={slider}
          id="thinking-slider"
          type="range"
          min={0}
          max={max}
          step="any"
          value={value}
          disabled={disabled || !max}
          aria-label="推理档位"
          aria-valuetext={label}
          onInput={(event) => setPreview(event.currentTarget.valueAsNumber)}
          onPointerDown={() => setDragging(true)}
          onPointerUp={() => setDragging(false)}
          onPointerCancel={() => {
            setDragging(false);
            setPreview(undefined);
          }}
          onLostPointerCapture={() => setDragging(false)}
          onKeyDown={keyDown}
        />
      </div>
    </>
  );
}

/** 以提供方和 ID 提交选择，按钮显示 Pi 回执确认的模型与档位。 */
export function ModelPicker({ status, candidates, busy, error, onRead, onModel, onLevel }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [listOpen, setListOpen] = useState(false);
  const model = status.model;
  const catalog = candidates?.sessionId === status.session?.id ? candidates : undefined;
  const models = catalog?.models ?? [];
  const levels =
    catalog?.model?.id === model?.id && catalog?.model?.provider === model?.provider
      ? (catalog?.thinkingLevels ?? [])
      : [];
  const enabled = status.actions.canChangeSettings && !busy;
  const title = model ? modelLabel(model.id) : "选择模型";
  const effort = levelLabel(status.thinkingLevel);
  return (
    <>
      <button
        id="model-effort-trigger"
        className="quiet"
        type="button"
        ref={trigger}
        popoverTarget="model-popover"
        aria-haspopup="dialog"
        aria-label={`模型与推理档位，${title} · ${effort}`}
        title={`${model?.provider ?? ""}/${model?.id ?? ""} · ${effort}`}
        disabled={!status.actions.canChangeSettings && !busy}
      >
        <span className="model-name">{title}</span>
        <span className="effort-label"> · {effort}</span>
      </button>
      <div
        id="model-popover"
        ref={panel}
        popover="auto"
        role="dialog"
        aria-label="模型与推理档位"
        onToggle={(event) => {
          if (event.newState === "open") {
            setListOpen(false);
            if (enabled) onRead();
          }
        }}
      >
        <button
          type="button"
          id="model-current"
          aria-expanded={listOpen}
          aria-controls="model-list"
          title={model ? `${model.provider}/${model.id}` : title}
          disabled={!enabled || !models.length}
          onClick={() => setListOpen(!listOpen)}
        >
          <span>{title}</span>
        </button>
        <div id="model-list" hidden={!listOpen} role="group" aria-label="模型候选">
          {models.map((item) => {
            const selected = item.id === model?.id && item.provider === model.provider;
            const duplicate = models.some(
              (other) => other.id === item.id && other.provider !== item.provider,
            );
            return (
              <button
                type="button"
                className="model-option quiet"
                key={JSON.stringify([item.provider, item.id])}
                data-model-id={item.id}
                data-provider={item.provider}
                aria-pressed={selected}
                title={`${item.provider}/${item.id}`}
                disabled={!enabled}
                onClick={() => {
                  setListOpen(false);
                  panel.current?.hidePopover();
                  trigger.current?.focus();
                  if (!selected) onModel(item);
                }}
              >
                <span>{modelLabel(item.id)}</span>
                {duplicate && <small>{item.provider}</small>}
                {selected && (
                  <span className="model-check" aria-hidden="true">
                    ✓
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <EffortSlider
          key={JSON.stringify([model?.provider, model?.id, status.thinkingLevel])}
          levels={levels}
          current={status.thinkingLevel}
          disabled={!enabled}
          onLevel={onLevel}
        />
        {!busy && !models.length && !error && (
          <p className="picker-feedback">当前会话没有可选模型</p>
        )}
        {error && (
          <p role="alert" className="error">
            {error}{" "}
            <button type="button" disabled={!enabled} onClick={onRead}>
              重试
            </button>
          </p>
        )}
      </div>
      {error && (
        <span className="error picker-error" role="status">
          {error}
        </span>
      )}
    </>
  );
}
