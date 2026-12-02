// 同一弹层中依次浏览提供方和模型，Pi 回执决定当前选中项。
import { t, type MessageKey } from "../shared/i18n";
import { useRef, useState, type KeyboardEvent } from "react";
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
const labels: Record<string, MessageKey> = {
  off: "关闭",
  minimal: "最低",
  low: "低",
  medium: "中",
  high: "高",
  xhigh: "最高",
  max: "最大",
};
function levelLabel(level: string) {
  return Object.hasOwn(labels, level) ? t(labels[level]) : level;
}
const modelLabel = (id: string) =>
  id
    .split(/([\s-])/)
    .map((word) =>
      word.toLowerCase() === "gpt" ? "GPT" : word.replace(/^[a-z]/, (c) => c.toUpperCase()),
    )
    .join("");
type Page = "providers" | "models" | "levels";

export function ModelPicker({ status, candidates, busy, error, onRead, onModel, onLevel }: Props) {
  const panel = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null),
    search = useRef<HTMLInputElement>(null);
  const [page, setPage] = useState<Page>("providers");
  const [provider, setProvider] = useState("");
  const [query, setQuery] = useState("");
  const catalog = candidates?.sessionId === status.session?.id ? candidates : undefined;
  const model = status.model;
  const title = model ? modelLabel(model.id) : t("选择模型");
  const enabled = status.actions.canChangeSettings && !busy;
  const models = catalog?.models ?? [];
  const counts = new Map<string, number>();
  for (const item of models) counts.set(item.provider, (counts.get(item.provider) ?? 0) + 1);
  const levels =
    catalog?.model?.id === model?.id && catalog?.model?.provider === model?.provider
      ? (catalog?.thinkingLevels ?? [])
      : [];
  const effort = levelLabel(status.thinkingLevel ?? "—");
  const filter = (value: string) => value.toLowerCase().includes(query.trim().toLowerCase());
  const providers = Array.from(counts.keys()).filter(filter);
  const matches = models.filter((item) => item.provider === provider && filter(item.id));
  const hasResults =
    page === "providers" ? providers.length : page === "models" ? matches.length : levels.length;
  function navigate(next: Page) {
    setPage(next);
    setQuery("");
    requestAnimationFrame(() => {
      if (next === "levels")
        panel.current
          ?.querySelector<HTMLButtonElement>(
            '.picker-results:not([hidden]) button[aria-pressed="true"], .picker-results:not([hidden]) button',
          )
          ?.focus();
      else search.current?.focus();
    });
  }
  function close() {
    panel.current?.hidePopover();
    trigger.current?.focus();
  }
  function navigateKeys(e: KeyboardEvent<HTMLDivElement>) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    const rows = Array.from(
      e.currentTarget.querySelectorAll<HTMLButtonElement>(
        ".picker-results:not([hidden]) button:enabled",
      ),
    );
    if (e.key === "Enter" && e.target === search.current) {
      e.preventDefault();
      rows[0]?.click();
      return;
    }
    if (!rows.length || !["ArrowDown", "ArrowUp"].includes(e.key)) return;
    e.preventDefault();
    const index = rows.indexOf(document.activeElement as HTMLButtonElement);
    rows[
      index < 0
        ? e.key === "ArrowDown"
          ? 0
          : rows.length - 1
        : (index + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length
    ]?.focus();
  }
  return (
    <>
      <button
        id="model-effort-trigger"
        className="quiet"
        type="button"
        ref={trigger}
        popoverTarget="model-popover"
        aria-haspopup="dialog"
        title={`${model?.provider ?? ""}/${model?.id ?? ""} · ${effort}`}
        disabled={!status.actions.canChangeSettings && !busy}
      >
        <span className="icon model-glyph" aria-hidden="true" />
        <span className="model-name">{title}</span>
        <span className="effort-label">{effort}</span>
      </button>
      <div
        id="model-popover"
        ref={panel}
        popover="auto"
        role="dialog"
        aria-label={t("选择模型与推理档位")}
        onKeyDown={navigateKeys}
        onToggle={(e) => {
          if (e.newState === "open") {
            navigate("providers");
            if (enabled) onRead();
          }
        }}
      >
        <header className="picker-title">
          {page !== "providers" && (
            <button
              type="button"
              id="picker-back"
              aria-label={t("返回 Provider 列表")}
              onClick={() => navigate("providers")}
            >
              ‹
            </button>
          )}
          <strong>
            {page === "providers"
              ? t("选择 Provider")
              : page === "models"
                ? provider
                : t("推理档位")}
          </strong>
        </header>
        {page !== "levels" && (
          <label className="picker-filter">
            <span aria-hidden="true" />
            <input
              ref={search}
              id="picker-search"
              aria-label={page === "models" ? t("搜索模型") : t("搜索 Provider")}
              placeholder={page === "models" ? t("搜索模型…") : t("搜索 Provider…")}
              value={query}
              onChange={(e) => setQuery(e.currentTarget.value)}
            />
          </label>
        )}
        <div
          className="picker-results"
          id="model-provider"
          hidden={page !== "providers"}
          role="group"
          aria-label="Provider"
        >
          {providers.map((name) => (
            <button
              key={name}
              type="button"
              data-provider={name}
              disabled={!enabled}
              onClick={() => {
                setProvider(name);
                navigate("models");
              }}
            >
              <span>{name}</span>
              <small>
                {counts.get(name)} {t("个模型")}
              </small>
              <i aria-hidden="true">›</i>
            </button>
          ))}
        </div>
        <div
          className="picker-results"
          id="model-list"
          hidden={page !== "models"}
          role="group"
          aria-label={t("{0} 模型", provider)}
        >
          {matches.map((item) => {
            const current = model?.provider === item.provider && model.id === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className="model-option"
                data-provider={item.provider}
                data-model-id={item.id}
                disabled={!enabled}
                aria-pressed={current}
                onClick={() => {
                  close();
                  if (!current) onModel(item);
                }}
              >
                <span>{modelLabel(item.id)}</span>
                {current && <small>{t("✓ 当前")}</small>}
              </button>
            );
          })}
        </div>
        <div
          className="picker-results"
          hidden={page !== "levels"}
          role="group"
          aria-label={t("推理档位")}
        >
          {levels.map((level) => (
            <button
              type="button"
              key={level}
              data-level={level}
              aria-pressed={level === status.thinkingLevel}
              disabled={!enabled}
              onClick={() => {
                if (level !== status.thinkingLevel) onLevel(level);
                navigate("providers");
              }}
            >
              <span>{levelLabel(level)}</span>
              {level === status.thinkingLevel && <small>{t("✓ 当前")}</small>}
            </button>
          ))}
        </div>
        {!hasResults && !error && (
          <p className="picker-feedback" role="status">
            {busy ? t("正在读取…") : query ? t("没有匹配项") : t("暂无可选项")}
          </p>
        )}
        {page === "providers" && (
          <button
            className="picker-footer"
            type="button"
            id="thinking-level"
            disabled={!enabled || !levels.length}
            onClick={() => navigate("levels")}
          >
            <span>{t("推理档位")}</span>
            <strong>{effort}</strong>
            <i aria-hidden="true">›</i>
          </button>
        )}
        {error && (
          <p role="alert" className="error">
            {error}{" "}
            <button type="button" disabled={!enabled} onClick={onRead}>
              {t("重试")}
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
