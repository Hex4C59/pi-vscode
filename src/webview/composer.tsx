// 输入区：管理光标处的文件候选，保留输入法和提问的键盘操作。
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { referenceLabel, type SidebarReference } from "../contracts/sidebar";
import {
  getFileReferenceQuery,
  sameFileReferenceQuery,
  type FileReferenceQuery,
} from "./fileReferenceQuery";
import type { FileSearch } from "./sidebarState";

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
  draft: string;
  canSend: boolean;
  canStop: boolean;
  references: SidebarReference[];
  fileSearch?: FileSearch;
  promptError?: string;
  onDraftChange(draft: string): void;
  onFileQuery(query: FileReferenceQuery): void;
  onCloseFileSearch(): void;
  onChooseFile(requestId: string, id: string): void;
  onOpenReference(id: string): void;
  onRemoveReference(id: string): void;
  onSubmit(): void;
  onStop(): void;
};

const queryAt = (input: HTMLTextAreaElement) =>
  getFileReferenceQuery(input.value, input.selectionStart, input.selectionEnd);
const optionId = (index: number) => `file-candidate-${index}`;

/** 草稿和引用由页面状态持有，焦点与高亮留在输入区。 */
export function Composer({
  draft,
  canSend,
  canStop,
  references,
  fileSearch,
  promptError,
  onDraftChange,
  onFileQuery,
  onCloseFileSearch,
  onChooseFile,
  onOpenReference,
  onRemoveReference,
  onSubmit,
  onStop,
}: ComposerProps) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  const composing = useRef(false);
  const observed = useRef<FileReferenceQuery | undefined>(undefined);
  const restoreCaret = useRef<{ start: number; draft: string } | undefined>(undefined);
  const [highlight, setHighlight] = useState<{ requestId: string; index: number }>();
  const items = fileSearch?.items ?? [];
  const active = highlight && highlight.requestId === fileSearch?.requestId ? highlight.index : 0;
  const activeId = items[active] && optionId(active);
  const sendEnabled = canSend && Boolean(draft.trim());

  const updateQuery = (input: HTMLTextAreaElement, edited = false) => {
    if (composing.current) return;
    const next = queryAt(input);
    if (next) {
      if (edited || !sameFileReferenceQuery(observed.current, next)) onFileQuery(next);
    } else {
      onCloseFileSearch();
    }
    observed.current = next;
  };

  const chooseFile = (id: string) => {
    const input = textarea.current!;
    if (!fileSearch || composing.current) return;
    const { requestId, query } = fileSearch;
    if (!sameFileReferenceQuery(queryAt(input), query)) {
      updateQuery(input);
      return;
    }
    const { start, end } = query;
    restoreCaret.current = { start, draft: draft.slice(0, start) + draft.slice(end) };
    onChooseFile(requestId, id);
  };

  useLayoutEffect(() => {
    const restore = restoreCaret.current;
    restoreCaret.current = undefined;
    // 先等受控草稿完成替换，再恢复光标，以免 React 把光标移到末尾。
    if (!restore || restore.draft !== draft) return;
    const input = textarea.current!;
    input.focus();
    input.setSelectionRange(restore.start, restore.start);
    observed.current = queryAt(input);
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
      {references.length ? (
        <ul id="references" className="references" aria-label="引用">
          {references.map((reference) => {
            const { id, kind, path } = reference;
            const label = referenceLabel(reference);
            return (
              <li key={id} data-kind={kind} data-path={path}>
                {kind === "selection" ? (
                  <button
                    type="button"
                    className="quiet reference-label"
                    title={label}
                    onClick={() => onOpenReference(id)}
                  >
                    {label}
                  </button>
                ) : (
                  <span className="reference-label" title={label}>
                    {label}
                  </span>
                )}
                <button
                  type="button"
                  className="quiet remove-reference"
                  aria-label={`移除引用 ${label}`}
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
        {fileSearch ? (
          <div className="file-search">
            <ul id="file-candidates" role="listbox" aria-label="工作区文件">
              {items.map(({ id, path }, index) => (
                <li
                  key={id}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === active}
                  // 鼠标选择不移走输入焦点，才能按当前光标替换查询。
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => chooseFile(id)}
                >
                  {path}
                </li>
              ))}
            </ul>
            {!items.length ? (
              <div role="status">
                {fileSearch.error ?? (fileSearch.items ? "没有匹配的文件" : "正在搜索文件…")}
              </div>
            ) : null}
          </div>
        ) : null}
        <textarea
          ref={textarea}
          id="prompt"
          rows={3}
          aria-label="提问内容"
          aria-autocomplete="list"
          aria-controls={fileSearch ? "file-candidates" : undefined}
          aria-activedescendant={activeId}
          placeholder="描述任务，输入 @ 引用文件…"
          value={draft}
          onChange={(event) => {
            onDraftChange(event.currentTarget.value);
            updateQuery(event.currentTarget, true);
          }}
          onSelect={(event) => updateQuery(event.currentTarget)}
          onBlur={() => {
            observed.current = undefined;
            onCloseFileSearch();
          }}
          onCompositionStart={() => {
            composing.current = true;
            onCloseFileSearch();
          }}
          onCompositionEnd={(event) => {
            composing.current = false;
            updateQuery(event.currentTarget, true);
          }}
          onKeyDown={(event) => {
            const { key, shiftKey, keyCode, nativeEvent } = event;
            const isComposing = composing.current || nativeEvent.isComposing;
            if (isComposing || keyCode === 229) return;
            if (fileSearch && key === "Escape") {
              event.preventDefault();
              onCloseFileSearch();
              return;
            }
            if (
              fileSearch &&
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
                  requestId: fileSearch.requestId,
                  index: Math.max(0, Math.min(items.length - 1, index)),
                });
              }
              return;
            }
            if (!shouldSubmit({ key, shiftKey, isComposing, keyCode })) return;
            event.preventDefault();
            if (fileSearch) {
              const item = items[active];
              if (item) chooseFile(item.id);
            } else if (sendEnabled) onSubmit();
          }}
        />
      </div>
      {promptError ? (
        <div id="prompt-error" className="prompt-error" role="alert">
          {promptError}
        </div>
      ) : null}
      <div className="actions">
        <button id="stop" type="button" hidden={!canStop} onClick={onStop}>
          停止
        </button>
        <button
          id="send"
          type="submit"
          title="Enter 发送 · Shift+Enter 换行"
          disabled={!sendEnabled}
        >
          发送
        </button>
      </div>
    </form>
  );
}
