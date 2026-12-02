// 聊天记录：按记录 ID 渲染，助手 Markdown 净化后再显示，工具内容保持纯文本。
import { getLanguage } from "../../shared/i18n";
import { useTranslation } from "../interfaceLanguage";
import { Fragment, memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { fileFragment, ResponseMarkdown } from "./responseMarkdown";
import { CopyButton } from "./copyButton";
import { ExecutionGroup } from "./executionGroup";
import { transcriptBlocks, turnFooters } from "./executionSteps";
import type { SidebarEntry } from "../../contracts/sidebar";

function MessageTime({ stamp, className }: { stamp: number; className?: string }) {
  const date = new Date(stamp);
  return (
    <time
      className={className}
      dateTime={date.toISOString()}
      title={date.toLocaleString(getLanguage())}
    >
      {date.toLocaleTimeString(getLanguage(), { hour: "numeric", minute: "2-digit" })}
    </time>
  );
}

const TranscriptEntryView = memo(function TranscriptEntryView({
  entry,
}: {
  entry: Exclude<SidebarEntry, { kind: "tool" }>;
}) {
  const t = useTranslation();
  return (
    <>
      <article
        className={`entry ${entry.kind}`}
        aria-label={
          entry.kind === "assistant"
            ? t("Pi 回复")
            : entry.kind === "user"
              ? t("用户消息")
              : undefined
        }
      >
        {entry.kind === "assistant" ? (
          <ResponseMarkdown text={entry.text} />
        ) : (
          <div>{entry.text}</div>
        )}
      </article>
      {entry.kind === "user" && entry.timestamp !== undefined && (
        <MessageTime className="request-time" stamp={entry.timestamp} />
      )}
    </>
  );
});

function ReplyFooter({ entry }: { entry: Extract<SidebarEntry, { kind: "assistant" }> }) {
  const t = useTranslation();
  return (
    <footer className="reply-footer" aria-label={t("回复操作与来源")}>
      {entry.text && <CopyButton kind="reply" text={entry.text} label={t("复制整条回复")} />}
      <div className="reply-meta">
        {entry.timestamp !== undefined && <MessageTime stamp={entry.timestamp} />}
        {entry.model && (
          <span className="reply-model" title={entry.model}>
            {entry.model}
          </span>
        )}
        {entry.totalTokens !== undefined && entry.totalTokens > 0 && (
          <span title={t("本轮助手回复的总 token 数")}>
            {entry.totalTokens.toLocaleString(getLanguage())} tokens
          </span>
        )}
      </div>
    </footer>
  );
}

const pageSize = 60;

/** 记录列表；以记录 ID 作为 key，流式更新时保留同一张工具卡。 */
export const TranscriptView = memo(function TranscriptView({
  entries,
  settled = true,
  onOpenFile,
  onNewSession,
}: {
  entries: SidebarEntry[];
  settled?: boolean;
  onNewSession?(): void;
  onOpenFile(path: string): void;
}) {
  const blocks = useMemo(
    () => transcriptBlocks(entries.filter((entry) => entry.kind !== "assistant" || entry.text)),
    [entries],
  );
  const t = useTranslation();
  const footers = useMemo(() => turnFooters(entries, settled), [entries, settled]);
  const [start, setStart] = useState(() => Math.max(0, blocks.length - pageSize));
  const beforePrepend = useRef<number | undefined>(undefined);
  const viewport = useRef<HTMLElement>(null);
  const follow = useRef(true);
  const [away, setAway] = useState(false);
  useLayoutEffect(() => {
    const el = viewport.current!;
    if (!entries.length) follow.current = true;
    if (beforePrepend.current !== undefined) {
      el.scrollTop = el.scrollHeight - beforePrepend.current;
      beforePrepend.current = undefined;
    } else if (follow.current) el.scrollTop = el.scrollHeight;
  }, [entries, start, settled]);
  return (
    <main
      id="conversation"
      ref={viewport}
      aria-label={t("会话记录")}
      onClick={(event) => {
        if (!(event.target instanceof Element)) return;
        const anchor = event.target.closest(".assistant a");
        if (anchor?.getAttribute("href") !== fileFragment) return;
        event.preventDefault();
        const path = anchor.getAttribute("data-file-path");
        if (path) onOpenFile(path);
      }}
      onScroll={(event) => {
        const el = event.currentTarget;
        follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 24;
        setAway(!follow.current);
      }}
    >
      <div id="empty" hidden={entries.length > 0}>
        <span className="welcome-mark" aria-hidden="true" />
        <h1>{t("你想在这个项目里做什么？")}</h1>
      </div>
      {entries.length > 0 && start === 0 && (
        <div className="conversation-start">
          <button
            className="quiet"
            id="conversation-restart"
            type="button"
            disabled={!onNewSession}
            onClick={onNewSession}
            title={t("开始新会话，当前记录可从历史打开")}
          >
            {t("重新开始")}
          </button>
        </div>
      )}
      {start > 0 && (
        <button
          type="button"
          className="quiet"
          onClick={() => {
            const el = viewport.current!;
            beforePrepend.current = el.scrollHeight - el.scrollTop;
            setStart(Math.max(0, start - pageSize));
          }}
        >
          {t("加载更早的记录")}
        </button>
      )}
      <div id="entries">
        {blocks.slice(start).map((block) => {
          const anchor =
            block.kind === "execution" ? block.steps[block.steps.length - 1].id : block.id;
          const footer = footers.get(anchor);
          return (
            <Fragment key={block.id}>
              {block.kind === "execution" ? (
                <ExecutionGroup steps={block.steps} />
              ) : (
                <TranscriptEntryView entry={block} />
              )}
              {footer && <ReplyFooter entry={footer} />}
            </Fragment>
          );
        })}
      </div>
      {away && (
        <button
          type="button"
          className="jump-latest"
          onClick={() => {
            const el = viewport.current!;
            el.scrollTop = el.scrollHeight;
            follow.current = true;
            setAway(false);
          }}
        >
          {t("回到最新 ↓")}
        </button>
      )}
    </main>
  );
});
