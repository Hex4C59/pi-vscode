// 审批卡：拆开 permissions 的纯文本选择提示，按原选项值应答。
import { useState } from "react";
import type { SidebarDialog } from "../contracts/sidebar";
import { t } from "../shared/i18n";

type SelectDialog = Extract<SidebarDialog, { method: "select" }>;
type ApprovalPreview = {
  title: string;
  cwd?: string;
  operation?: string;
  reason?: string;
  details?: string[];
  body?: string;
};

export function isApprovalSelect(dialog: SelectDialog) {
  return (
    dialog.options.includes("Allow once") &&
    dialog.options.includes("Deny") &&
    /^(?:Bash outside sandbox|PowerShell outside sandbox|Tool execution requires confirmation|Navigator edit-once)\r?\n/.test(
      dialog.title,
    )
  );
}

// RPC 文本里的命令和路径是 JSON 字符串。只还原排版用的换行，控制字符保持可见。
function displayString(encoded: string, multiline = false): string | undefined {
  try {
    const value: unknown = JSON.parse(encoded);
    if (typeof value !== "string") return undefined;
    return value.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, (character) => {
      if (multiline && character === "\n") return character;
      const hex = character.codePointAt(0)!.toString(16);
      return character.length === 1 ? "\\u" + hex.padStart(4, "0") : "\\u{" + hex + "}";
    });
  } catch {
    return undefined;
  }
}

function approvalPreview(text: string): ApprovalPreview {
  const [title, ...lines] = text.split(/\r?\n/);
  const fallback = { title, body: lines.join("\n") };
  if (title.endsWith(" outside sandbox")) {
    const [directory, command, reason, scope, policy] = lines;
    if (
      lines.length !== 5 ||
      !directory.startsWith("Working directory: ") ||
      !command.startsWith("Command: ") ||
      !reason.startsWith("Reason: ") ||
      !scope.startsWith("Scope: ") ||
      !policy.startsWith("Allow once applies only ")
    )
      return fallback;
    const cwd = displayString(directory.slice("Working directory: ".length));
    const operation = displayString(command.slice("Command: ".length), true);
    if (cwd === undefined || operation === undefined) return fallback;
    return {
      title,
      cwd,
      operation,
      reason: reason.slice("Reason: ".length),
      details: [scope, policy],
    };
  }
  if (title === "Tool execution requires confirmation") {
    const [tool, reason, directory, ...rest] = lines;
    const policy = rest.pop();
    if (
      !tool?.startsWith("Tool: ") ||
      !reason?.startsWith("Reason: ") ||
      !directory?.startsWith("Working directory: ") ||
      !policy?.startsWith("Approval applies only ") ||
      !rest.length
    )
      return fallback;
    const name = displayString(tool.slice("Tool: ".length));
    const cwd = displayString(directory.slice("Working directory: ".length));
    if (!name || cwd === undefined) return fallback;
    const operation = rest
      .map((line) =>
        line.startsWith("Command: ")
          ? (displayString(line.slice("Command: ".length), true) ?? line)
          : line,
      )
      .join("\n");
    return {
      title: title + " · " + name,
      cwd,
      operation,
      reason: reason.slice("Reason: ".length),
      details: [policy],
    };
  }
  return fallback;
}

/** 只折叠模板说明，按钮按插件给出的候选逐个呈现。 */
export function ApprovalCard({
  dialog,
  onAnswer,
}: {
  dialog: SelectDialog;
  onAnswer(value: string | null): void;
}) {
  const preview = approvalPreview(dialog.title);
  const [expanded, setExpanded] = useState(false);
  const terminal = /^(Bash|PowerShell) outside sandbox$/.test(preview.title);
  const headline = preview.reason || preview.title;
  return (
    <section
      id="interaction"
      className="interaction approval-card"
      aria-labelledby="dialog-title"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          event.preventDefault();
          onAnswer("Deny");
        }
      }}
    >
      <div className="approval-header">
        <span
          className={terminal ? "approval-terminal" : "icon mode-shield-alert"}
          aria-hidden="true"
        >
          {terminal ? "›_" : ""}
        </span>
        <span>{terminal ? t("终端") : t("工具执行审批")}</span>
        {preview.reason && <span className="approval-risk">{preview.title}</span>}
      </div>
      <strong id="dialog-title">{headline}</strong>
      {preview.operation !== undefined && (
        <pre className="approval-command" tabIndex={0}>
          <code>{preview.operation}</code>
        </pre>
      )}
      {preview.body && <p className="approval-body">{preview.body}</p>}
      <div className="approval-actions">
        {dialog.options
          .filter((option) => option !== "Allow once")
          .map((option) => (
            <button
              type="button"
              key={option}
              className="approval-secondary"
              onClick={() => onAnswer(option)}
            >
              {option === "Deny" ? (
                <>
                  {t("拒绝")} <kbd aria-hidden="true">Esc</kbd>
                </>
              ) : (
                option
              )}
            </button>
          ))}
        <div className="approval-split">
          <button type="button" className="approval-primary" onClick={() => onAnswer("Allow once")}>
            {t("允许这次")} <kbd aria-hidden="true">↵</kbd>
          </button>
          <button
            type="button"
            className="approval-toggle"
            aria-expanded={expanded}
            aria-controls="approval-details"
            aria-label={t("详情")}
            title={t("详情")}
            onClick={() => setExpanded(!expanded)}
          >
            <span className="icon" aria-hidden="true" />
          </button>
        </div>
      </div>
      <div id="approval-details" hidden={!expanded}>
        {preview.cwd !== undefined && <p>{t("工作目录：{0}", preview.cwd)}</p>}
        {preview.details?.map((line) => (
          <p key={line}>{line}</p>
        ))}
        <button type="button" className="quiet approval-cancel" onClick={() => onAnswer(null)}>
          {t("取消")}
        </button>
      </div>
    </section>
  );
}
