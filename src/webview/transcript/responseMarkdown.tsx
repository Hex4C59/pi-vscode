// 助手回复：净化 Markdown，再把其中的代码块交给可操作的只读组件。
import DOMPurify from "dompurify";
import { Marked } from "marked";
import { createElement, type ReactNode } from "react";
import { CodeBlock } from "./codeBlock";

export const fileFragment = "#pi-file";

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

const markdown = new Marked({
  renderer: {
    code({ text, lang }) {
      const language = lang?.trim().split(/\s+/, 1)[0] ?? "";
      return `<pre data-language="${escapeHtml(language)}"><code>${escapeHtml(text)}</code></pre>\n`;
    },
    link({ href, tokens }) {
      if (
        /^(?:[a-z][a-z\d+.-]*:|[/\\]{2}|[#?])/i.test(href.replace(/:\d+$/, "")) &&
        !/^[a-z]:[/\\]/i.test(href)
      )
        return false;
      // 用片段保留文件路径，浏览器不会把它当成外部地址。
      return `<a href="${fileFragment}" data-file-path="${escapeHtml(href)}">${this.parser.parseInline(tokens)}</a>`;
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

function renderNode(node: Node, key: number): ReactNode {
  if (node.nodeType !== Node.ELEMENT_NODE) return node.textContent;
  const el = node as Element;
  if (el.localName === "pre") {
    return (
      <CodeBlock
        key={key}
        language={el.getAttribute("data-language") ?? ""}
        text={el.textContent}
      />
    );
  }
  const attributes = Object.fromEntries(
    Array.from(el.attributes, (attr) => [attr.name, attr.value]),
  );
  const children = el.hasChildNodes() ? Array.from(el.childNodes, renderNode) : undefined;
  return createElement(el.localName, { ...attributes, key }, children);
}

/** 流式回复和恢复的历史使用相同的净化规则和片段位置。 */
export function ResponseMarkdown({ text }: { text: string }) {
  const fragment = DOMPurify.sanitize(markdown.parse(text, { async: false }), {
    ALLOWED_TAGS: allowedTags,
    ALLOWED_ATTR: ["href", "title", "start", "data-file-path", "data-language"],
    ADD_URI_SAFE_ATTR: ["data-file-path", "data-language"],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    ALLOWED_URI_REGEXP: /^(?:https?:\/\/|#pi-file$)/i,
    RETURN_DOM_FRAGMENT: true,
  });
  return <div>{Array.from(fragment.childNodes, renderNode)}</div>;
}
