// 聊天记录：按记录 ID 渲染，助手 Markdown 净化后再显示，工具内容保持纯文本。
import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import DOMPurify from "dompurify";
import { Marked } from "marked";
import { ExecutionGroup } from "./executionGroup";
import { transcriptBlocks } from "./executionSteps";
import type { SidebarEntry } from "../../contracts/sidebar";

const fileFragment = "#pi-file";
const markdown = new Marked({
  renderer: {
    link({ href, tokens }) {
      if (
        /^(?:[a-z][a-z\d+.-]*:|[/\\]{2}|[#?])/i.test(href.replace(/:\d+$/, "")) &&
        !/^[a-z]:[/\\]/i.test(href)
      )
        return false;
      // 用片段保留文件路径，浏览器不会把它当成外部地址。
      const path = href.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
      return `<a href="${fileFragment}" data-file-path="${path}">${this.parser.parseInline(tokens)}</a>`;
    },
  },
});

const allowedTags = [
  "a",
  "blockquote",
  "br",
  "code",
  "del",
  "em",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "li",
  "ol",
  "p",
  "pre",
  "strong",
  "table",
  "tbody",
  "td",
  "th",
  "thead",
  "tr",
  "ul",
];

/** 模型输出可能带 HTML，渲染前去掉可执行内容和远程图片。 */
function renderMarkdown(text: string) {
  const html = markdown.parse(text, { async: false });
  return {
    __html: DOMPurify.sanitize(html, {
      ALLOWED_TAGS: allowedTags,
      ALLOWED_ATTR: ["href", "title", "start"],
      ALLOWED_URI_REGEXP: /^(?:https?:\/\/|#pi-file$)/i,
    }),
  };
}

const TranscriptEntryView = memo(function TranscriptEntryView({
  entry,
}: {
  entry: Exclude<SidebarEntry, { kind: "tool" }>;
}) {
  return (
    <article
      className={`entry ${entry.kind}`}
      aria-label={
        entry.kind === "assistant" ? "Pi 回复" : entry.kind === "user" ? "用户消息" : undefined
      }
    >
      {entry.kind === "assistant" ? (
        <div dangerouslySetInnerHTML={renderMarkdown(entry.text)} />
      ) : (
        <div>{entry.text}</div>
      )}
    </article>
  );
});

const pageSize = 60;

/** 记录列表；以记录 ID 作为 key，流式更新时保留同一张工具卡。 */
export const TranscriptView = memo(function TranscriptView({
  entries,
  onOpenFile,
}: {
  entries: SidebarEntry[];
  onOpenFile(path: string): void;
}) {
  const blocks = useMemo(() => transcriptBlocks(entries), [entries]);
  const [start, setStart] = useState(() => Math.max(0, blocks.length - pageSize));
  const beforePrepend = useRef<number | undefined>(undefined);
  const viewport = useRef<HTMLElement>(null);
  const follow = useRef(true);
  useLayoutEffect(() => {
    const el = viewport.current!;
    if (!entries.length) follow.current = true;
    if (beforePrepend.current !== undefined) {
      el.scrollTop = el.scrollHeight - beforePrepend.current;
      beforePrepend.current = undefined;
    } else if (follow.current) el.scrollTop = el.scrollHeight;
  }, [entries, start]);
  return (
    <main
      id="conversation"
      ref={viewport}
      aria-label="会话记录"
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
      }}
    >
      <div id="empty" hidden={entries.length > 0}>
        <span className="welcome-mark" aria-hidden="true" />
        <h1>想一起做点什么？</h1>
      </div>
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
          加载更早的记录
        </button>
      )}
      <div id="entries">
        {blocks
          .slice(start)
          .map((block) =>
            block.kind === "execution" ? (
              <ExecutionGroup key={block.id} steps={block.steps} />
            ) : (
              <TranscriptEntryView key={block.id} entry={block} />
            ),
          )}
      </div>
    </main>
  );
});
