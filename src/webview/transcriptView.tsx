// 聊天记录：按记录 ID 渲染，助手 Markdown 净化后再显示，工具内容保持纯文本。
import DOMPurify from "dompurify";
import { marked } from "marked";
import type { SidebarEntry } from "../contracts/sidebar";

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
  const html = marked.parse(text, { async: false });
  return {
    __html: DOMPurify.sanitize(html, {
      ALLOWED_TAGS: allowedTags,
      ALLOWED_ATTR: ["href", "title", "start"],
      ALLOWED_URI_REGEXP: /^https?:\/\//i,
    }),
  };
}

const toolLabels: Record<"running" | "done" | "error" | "stopped", string> = {
  running: "运行中",
  done: "完成",
  error: "失败",
  stopped: "已停止",
};

/** 单条记录；工具卡用 details，展开状态由浏览器按 DOM 保留。 */
export function TranscriptEntryView({ entry }: { entry: SidebarEntry }) {
  if (entry.kind === "tool")
    return (
      <details className="tool">
        <summary>
          <span>{entry.name}</span>
          <span className="badge" data-status={entry.status}>
            {toolLabels[entry.status]}
          </span>
        </summary>
        {entry.input ? <pre>{entry.input}</pre> : null}
        {entry.output ? <pre>{entry.output}</pre> : null}
      </details>
    );
  return (
    <article className={`entry ${entry.kind}`}>
      {entry.kind === "assistant" || entry.kind === "user" ? (
        <div className="speaker">{entry.kind === "assistant" ? "Pi" : "你"}</div>
      ) : null}
      {entry.kind === "assistant" ? (
        <div dangerouslySetInnerHTML={renderMarkdown(entry.text)} />
      ) : (
        <div>{entry.text}</div>
      )}
    </article>
  );
}

/** 记录列表；以记录 ID 作为 key，流式更新时保留同一张工具卡。 */
export function TranscriptView({ entries }: { entries: SidebarEntry[] }) {
  return (
    <main id="conversation" aria-label="会话记录">
      <div id="empty" hidden={entries.length > 0}>
        <h1>用 Pi 处理工作区任务</h1>
        <p>可以让 Pi 读代码、修复问题或运行测试。</p>
      </div>
      <div id="entries">
        {entries.map((entry) => (
          <TranscriptEntryView key={entry.id} entry={entry} />
        ))}
      </div>
    </main>
  );
}
