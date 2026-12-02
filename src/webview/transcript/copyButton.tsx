// 复制操作：将原文交给扩展宿主写入剪贴板，再在按钮旁显示回执。
import { t } from "../../shared/i18n";
import { createContext, useContext, useEffect, useState } from "react";

export const ClipboardWriter = createContext<((text: string) => Promise<boolean>) | null>(null);

/** 代码片段和完整回复共用系统剪贴板与键盘反馈。 */
export function CopyButton({
  text,
  label,
  kind,
}: {
  text: string;
  label: string;
  kind: "code" | "reply";
}) {
  const writeClipboard = useContext(ClipboardWriter)!;
  const [feedback, setFeedback] = useState("");
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(""), 2500);
    return () => clearTimeout(timer);
  }, [feedback]);
  async function copy() {
    const ok = await writeClipboard(text);
    setFeedback(ok ? t("已复制") : t("复制失败，请选中文字手动复制"));
  }
  return (
    <>
      <button
        className={`${kind}-copy`}
        type="button"
        title={label}
        aria-label={label}
        onClick={() => void copy()}
      >
        <span className="copy-glyph" aria-hidden="true" />
      </button>
      <span className={`${kind}-feedback`} role="status">
        {feedback}
      </span>
    </>
  );
}
