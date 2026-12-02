// 回复代码块：用当前主题显示只读预览，复制时取整段原文。
import { useTranslation } from "../interfaceLanguage";
import hljs from "highlight.js/lib/common";
import { memo, useId, useMemo, useState } from "react";
import { CopyButton } from "./copyButton";

const previewLines = 16;
const highlightLimit = 64 * 1024;

/** 超过预览行数的片段可原位展开，未知语言直接显示文本。 */
export const CodeBlock = memo(function CodeBlock({
  language,
  text,
}: {
  language: string;
  text: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const t = useTranslation();
  const codeId = useId();
  const lines = useMemo(() => text.split("\n"), [text]);
  const long = lines.length > previewLines;
  const visible = long && !expanded ? lines.slice(0, previewLines).join("\n") : text;
  const grammar = hljs.getLanguage(language);
  const highlighted = useMemo(() => {
    if (!grammar || visible.length > highlightLimit) return undefined;
    // 高亮器只接收原文；生成的 HTML 只含已转义的字符和本地语法标记。
    return { __html: hljs.highlight(visible, { language, ignoreIllegals: true }).value };
  }, [grammar, language, visible]);

  return (
    <div className="code-block">
      <div className="code-header">
        <span className="code-language">{grammar?.name || language || t("纯文本")}</span>
        <CopyButton kind="code" text={text} label={t("复制完整代码")} />
      </div>
      <pre id={codeId} tabIndex={0}>
        {highlighted ? <code dangerouslySetInnerHTML={highlighted} /> : <code>{visible}</code>}
      </pre>
      {long && (
        <button
          className="code-expand"
          type="button"
          aria-expanded={expanded}
          aria-controls={codeId}
          onClick={() => setExpanded(!expanded)}
        >
          <span className="icon i-chevron" aria-hidden="true" />
          {expanded ? t("收起代码") : t("展开剩余 {0} 行", lines.length - previewLines)}
        </button>
      )}
    </div>
  );
});
