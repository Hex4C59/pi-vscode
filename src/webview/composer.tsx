// 输入区：处理候选、提问和截图粘贴，保留浏览器的文本编辑操作。
import { t } from "../shared/i18n";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { SidebarCommand, SidebarReference } from "../contracts/sidebar";
import { referenceLabel } from "../shared/reference";
import {
  completeCommand,
  getCommandQuery,
  sameCommandQuery,
  type CommandQuery,
} from "./commandQuery";
import {
  getFileReferenceQuery,
  sameFileReferenceQuery,
  type FileReferenceQuery,
} from "./fileReferenceQuery";
import type { CommandSearch, FileSearch } from "./sidebarState";

/** 只有不按 Shift 且完成组词的回车才提交。 */
export function shouldSubmit(event: {
  key: string;
  shiftKey: boolean;
  isComposing: boolean;
  keyCode: number;
}) {
  if (event.key !== "Enter" || event.shiftKey) return false;
  // 部分浏览器在组词确认时仍报 229，两种信号都要拦住。
  return !event.isComposing && event.keyCode !== 229;
}

type ComposerProps = {
  contextActions?: ReactNode;
  modelPicker?: ReactNode;
  draft: string;
  canSend: boolean;
  canStop: boolean;
  canEnqueue: boolean;
  queue?: { steering: string[]; followUp: string[] };
  isPastingImage: boolean;
  references: SidebarReference[];
  imagePreviews: Record<string, string>;
  fileSearch?: FileSearch;
  commandSearch?: CommandSearch;
  commandPrefilled: boolean;
  promptError?: string;
  onDraftChange(draft: string): void;
  onPasteImages(images: File[]): void;
  onFileQuery(query: FileReferenceQuery): void;
  onCommandQuery(query: CommandQuery): void;
  onCloseCandidates(): void;
  onChooseFile(requestId: string, id: string): void;
  onChooseCommand(requestId: string, name: string): void;
  onOpenReference(id: string): void;
  onRemoveReference(id: string): void;
  onSubmit(mode?: "steer" | "follow_up"): void;
  onStop(): void;
};

function queriesAt(input: HTMLTextAreaElement, searchCommands = true) {
  const { value, selectionStart, selectionEnd } = input;
  const command = searchCommands ? getCommandQuery(value, selectionStart, selectionEnd) : undefined;
  const file = command ? undefined : getFileReferenceQuery(value, selectionStart, selectionEnd);
  return { command, file };
}

type Candidate = { id: string; label: string; command?: SidebarCommand };

/** 草稿和引用由页面状态持有，焦点与高亮留在输入区。 */
export function Composer({
  contextActions,
  modelPicker,
  draft,
  canSend,
  canStop,
  canEnqueue,
  queue,
  isPastingImage,
  references,
  imagePreviews,
  fileSearch,
  commandSearch,
  commandPrefilled,
  promptError,
  onDraftChange,
  onPasteImages,
  onFileQuery,
  onCommandQuery,
  onCloseCandidates,
  onChooseFile,
  onChooseCommand,
  onOpenReference,
  onRemoveReference,
  onSubmit,
  onStop,
}: ComposerProps) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  const composing = useRef(false);
  const observed = useRef<ReturnType<typeof queriesAt> | undefined>(undefined);
  const restoreCaret = useRef<{ start: number; draft: string } | undefined>(undefined);
  const [highlight, setHighlight] = useState<{ requestId: string; index: number }>();
  const [expandedImages, setExpandedImages] = useState<ReadonlySet<string>>(() => new Set());
  const search = commandSearch ?? fileSearch;
  const kind = commandSearch ? "command" : "file";
  const candidateName = commandSearch ? t("命令") : t("文件");
  const listId = `${kind}-candidates`;
  const optionId = (index: number) => `${kind}-candidate-${index}`;
  const items: Candidate[] = commandSearch
    ? (commandSearch.items ?? []).map((command) => ({
        id: command.name,
        label: `/${command.name}`,
        command,
      }))
    : (fileSearch?.items ?? []).map(({ id, path }) => ({ id, label: path }));
  const active = highlight && highlight.requestId === search?.requestId ? highlight.index : 0;
  const activeId = items[active] && optionId(active);
  const sendEnabled = canSend && Boolean(draft.trim());

  const queueMenu = useRef<HTMLDivElement>(null);
  function sendQueued(mode: "follow_up" | "steer") {
    if (!canEnqueue || !sendEnabled) return;
    queueMenu.current?.hidePopover();
    textarea.current?.focus();
    onSubmit(mode);
  }
  const updateQuery = (input: HTMLTextAreaElement, edited = false) => {
    if (composing.current) return;
    const next = queriesAt(input, canSend && (edited || !commandPrefilled));
    const previous = observed.current;
    if (next.command) {
      if (edited || !sameCommandQuery(previous?.command, next.command))
        onCommandQuery(next.command);
    } else if (next.file) {
      if (edited || !sameFileReferenceQuery(previous?.file, next.file)) onFileQuery(next.file);
    } else {
      onCloseCandidates();
    }
    observed.current = next;
  };

  const choose = (id: string) => {
    const input = textarea.current!;
    if (composing.current || input.value !== draft) return;
    const current = queriesAt(input);
    if (commandSearch) {
      const { requestId, query } = commandSearch;
      if (!sameCommandQuery(current.command, query)) {
        updateQuery(input);
        return;
      }
      restoreCaret.current = { start: id.length + 1, draft: completeCommand(draft, query, id) };
      onChooseCommand(requestId, id);
    } else if (fileSearch) {
      const { requestId, query } = fileSearch;
      if (!sameFileReferenceQuery(current.file, query)) {
        updateQuery(input);
        return;
      }
      const { start, end } = query;
      restoreCaret.current = { start, draft: draft.slice(0, start) + draft.slice(end) };
      onChooseFile(requestId, id);
    }
  };

  useLayoutEffect(() => {
    const restore = restoreCaret.current;
    restoreCaret.current = undefined;
    // 先等受控草稿完成替换，再恢复光标，以免 React 把光标移到末尾。
    if (!restore || restore.draft !== draft) return;
    const input = textarea.current!;
    input.focus();
    input.setSelectionRange(restore.start, restore.start);
    observed.current = queriesAt(input);
  });

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  return (
    <form
      id="composer"
      className="composer"
      onSubmit={(event) => {
        event.preventDefault();
        if (sendEnabled) onSubmit();
      }}
    >
      {queue && (queue.steering.length || queue.followUp.length) ? (
        <ul id="queue" className="queue" aria-label={t("等待投递的消息")}>
          {queue.steering.map((text, index) => (
            <li key={`steering-${index}`} data-kind="steering">
              <span className="queue-kind">{t("插话")}</span>
              {text}
            </li>
          ))}
          {queue.followUp.map((text, index) => (
            <li key={`follow-up-${index}`} data-kind="follow_up">
              <span className="queue-kind">{t("追加")}</span>
              {text}
            </li>
          ))}
        </ul>
      ) : null}
      {references.length ? (
        <ul id="references" className="references" aria-label={t("引用")}>
          {references.map((reference) => {
            const { id, kind } = reference;
            const label = referenceLabel(reference);
            if (kind === "image") {
              const preview = imagePreviews[id];
              const expanded = expandedImages.has(id);
              return (
                <li key={id} data-kind={kind} className="image-reference-item">
                  <figure className="image-reference" data-expanded={expanded ? "true" : undefined}>
                    {preview ? (
                      <img className="image-reference-image" src={preview} alt="" />
                    ) : (
                      <span className="image-reference-placeholder" aria-hidden="true">
                        <span className="icon i-image" />
                      </span>
                    )}
                    <button
                      type="button"
                      className="quiet remove-reference image-reference-remove"
                      aria-label={t("移除引用 {0}", label)}
                      title={t("移除图片")}
                      onClick={() => onRemoveReference(id)}
                    >
                      ×
                    </button>
                    <button
                      type="button"
                      className="quiet image-reference-caption"
                      title={label}
                      aria-expanded={expanded}
                      onClick={() =>
                        setExpandedImages((previous) => {
                          const next = new Set(previous);
                          if (!next.delete(id)) next.add(id);
                          return next;
                        })
                      }
                    >
                      <span className="reference-label">{label}</span>
                      <span className="icon i-chevron" aria-hidden="true" />
                    </button>
                  </figure>
                </li>
              );
            }
            return (
              <li key={id} data-kind={kind} data-path={reference.path}>
                {kind === "selection" ? (
                  <button
                    type="button"
                    className="quiet reference-label"
                    title={label}
                    onClick={() => onOpenReference(id)}
                  >
                    {label}
                  </button>
                ) : kind === "diagnostic" ? (
                  <details className="diagnostic-preview">
                    <summary title={label}>{label}</summary>
                    <div className="diagnostic-message">{reference.message}</div>
                    <pre>
                      <code>{reference.codeText}</code>
                    </pre>
                  </details>
                ) : (
                  <span className="reference-label" title={label}>
                    {label}
                  </span>
                )}
                <button
                  type="button"
                  className="quiet remove-reference"
                  aria-label={t("移除引用 {0}", label)}
                  onClick={() => onRemoveReference(id)}
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      <div className="composer-input">
        {search ? (
          <div className="candidate-popup">
            <ul
              id={listId}
              className="candidates"
              role="listbox"
              aria-label={commandSearch ? t("Pi 扩展命令") : t("工作区文件")}
            >
              {items.map(({ id, label, command }, index) => (
                <li
                  key={id}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === active}
                  data-name={command?.name}
                  // 鼠标选择不移走输入焦点，才能按当前光标替换查询。
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(id)}
                >
                  {command ? (
                    <>
                      <span className="command-label">
                        <strong>{label}</strong>
                        <span>{command.scope}</span>
                      </span>
                      {command.description ? <div>{command.description}</div> : null}
                    </>
                  ) : (
                    label
                  )}
                </li>
              ))}
            </ul>
            {!items.length ? (
              <div role="status">
                {search.error ??
                  (search.items
                    ? t("没有匹配的{0}", candidateName)
                    : t("正在搜索{0}…", candidateName))}
              </div>
            ) : null}
          </div>
        ) : null}
        <textarea
          ref={textarea}
          id="prompt"
          rows={1}
          aria-label={t("提问内容")}
          aria-autocomplete="list"
          aria-controls={search ? listId : undefined}
          aria-activedescendant={activeId}
          placeholder={t("与 Pi 对话")}
          title={t("描述任务，@ 引用文件，/ 选择命令")}
          value={draft}
          onPaste={(event) => {
            const images = Array.from(event.clipboardData.files).filter(({ type }) =>
              type.startsWith("image/"),
            );
            if (!images.length) return;
            event.preventDefault();
            onPasteImages(images);
          }}
          onChange={(event) => {
            onDraftChange(event.currentTarget.value);
            updateQuery(event.currentTarget, true);
          }}
          onSelect={(event) => updateQuery(event.currentTarget)}
          onBlur={() => {
            observed.current = undefined;
            onCloseCandidates();
          }}
          onCompositionStart={() => {
            composing.current = true;
            onCloseCandidates();
          }}
          onCompositionEnd={(event) => {
            composing.current = false;
            updateQuery(event.currentTarget, true);
          }}
          onKeyDown={(event) => {
            const { key, shiftKey, keyCode, nativeEvent } = event;
            const isComposing = composing.current || nativeEvent.isComposing;
            if (isComposing || keyCode === 229) return;
            if (search && key === "Escape") {
              event.preventDefault();
              onCloseCandidates();
              return;
            }
            if (
              search &&
              (key === "ArrowDown" || key === "ArrowUp") &&
              !shiftKey &&
              !event.ctrlKey &&
              !event.metaKey &&
              !event.altKey
            ) {
              event.preventDefault();
              if (items.length) {
                const index = active + (key === "ArrowDown" ? 1 : -1);
                setHighlight({
                  requestId: search.requestId,
                  index: Math.max(0, Math.min(items.length - 1, index)),
                });
              }
              return;
            }
            if (!shouldSubmit({ key, shiftKey, isComposing, keyCode })) return;
            event.preventDefault();
            // 按住 Enter 的连发不能把刚补全的命令送出。
            if (event.repeat) return;
            if (search) {
              const item = items[active];
              if (item) choose(item.id);
            } else if (sendEnabled) onSubmit();
          }}
        />
      </div>
      {isPastingImage ? <div role="status">{t("正在添加截图…")}</div> : null}
      {promptError ? (
        <div id="prompt-error" className="prompt-error" role="alert">
          {promptError}
        </div>
      ) : null}
      <div className="actions">
        <div className="composer-tools" role="group" aria-label={t("上下文与设置")}>
          {contextActions}
        </div>
        <div className="composer-execute" role="group" aria-label={t("模型与消息操作")}>
          {modelPicker}
          <button
            id="stop"
            className="submit-action"
            title={t("停止")}
            aria-label={t("停止")}
            type="button"
            hidden={!canStop}
            onClick={onStop}
          >
            <span className="icon i-stop" aria-hidden="true" />
          </button>
          {canEnqueue ? (
            sendEnabled && (
              <>
                <button
                  type="button"
                  id="queue-mode"
                  className="quiet"
                  popoverTarget="queue-actions"
                  aria-haspopup="menu"
                  aria-label={t("选择消息投递方式")}
                  title={t("选择消息投递方式")}
                >
                  <span aria-hidden="true">≡</span>
                  <span className="icon i-chevron" aria-hidden="true" />
                </button>
                <div
                  id="queue-actions"
                  ref={queueMenu}
                  role="menu"
                  aria-label={t("消息投递")}
                  popover="auto"
                  onToggle={(e) => {
                    if (e.newState === "open") queueMenu.current?.querySelector("button")?.focus();
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
                    e.preventDefault();
                    const rows = e.currentTarget.querySelectorAll("button");
                    rows[document.activeElement === rows[0] ? 1 : 0].focus();
                  }}
                >
                  <button
                    type="button"
                    role="menuitem"
                    id="queue-follow-up"
                    onClick={() => sendQueued("follow_up")}
                  >
                    <span aria-hidden="true">＋</span>
                    {t("追加到队列")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    id="queue-steer"
                    onClick={() => sendQueued("steer")}
                  >
                    <span aria-hidden="true">↳</span>
                    {t("插话")}
                  </button>
                </div>
              </>
            )
          ) : (
            <button
              id="send"
              className="submit-action"
              aria-label={t("发送")}
              type="submit"
              title={draft.trim() ? t("发送（Enter） · Shift+Enter 换行") : t("输入消息后可以发送")}
              disabled={!sendEnabled}
            >
              <span className="icon i-send" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </form>
  );
}
