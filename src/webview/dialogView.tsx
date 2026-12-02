// 待答提示：按 Pi 的请求 ID 显示一种对话框，回答一次后由宿主关闭。
import { t } from "../shared/i18n";
import type { SidebarDialog } from "../contracts/sidebar";
import { ApprovalCard, isApprovalSelect } from "./approvalCard";

export type DialogViewProps = {
  dialog?: SidebarDialog;
  onAnswer(value: string | boolean | null): void;
  onOpenWritePreview(id: string): void;
};

/** 写入审批和 Pi 提示都通过原请求 ID 应答。 */
export function DialogView({ dialog, onAnswer, onOpenWritePreview }: DialogViewProps) {
  if (!dialog) return null;
  if (dialog.method === "select" && isApprovalSelect(dialog)) {
    return <ApprovalCard key={dialog.id} dialog={dialog} onAnswer={onAnswer} />;
  }
  if (dialog.method === "tool_approval") {
    return (
      <section
        id="interaction"
        className="interaction approval-card"
        aria-label={t("工具执行审批")}
        data-approval-id={dialog.id}
      >
        <div className="approval-header">
          <span className="icon mode-shield-alert approval-warning" aria-hidden="true" />
          <strong id="dialog-title">{dialog.title}</strong>
        </div>
        <p className="approval-reason">{dialog.tool}</p>
        <pre className="approval-command" tabIndex={0}>
          <code>{dialog.input}</code>
        </pre>
        <div className="approval-actions">
          <button
            id="tool-allow"
            className="approval-primary"
            type="button"
            onClick={() => onAnswer(true)}
          >
            {t("允许")}
          </button>
          <button
            id="tool-deny"
            className="approval-secondary"
            type="button"
            onClick={() => onAnswer(false)}
          >
            {t("拒绝")}
          </button>
        </div>
      </section>
    );
  }
  if (dialog.method === "write_approval") {
    return (
      <section
        id="interaction"
        className="interaction write-approval"
        aria-labelledby="dialog-title"
        data-approval-id={dialog.id}
      >
        <strong id="dialog-title">
          {dialog.tool === "edit" ? t("允许修改文件？") : t("允许写入文件？")}
        </strong>
        <button id="write-preview" type="button" onClick={() => onOpenWritePreview(dialog.id)}>
          <code>{dialog.path}</code>
          <span>{t("查看 Diff")}</span>
        </button>
        <p className="write-description">
          {dialog.tool === "edit"
            ? t("edit · 替换文件中的指定内容。")
            : t("write · 新建文件或覆盖原内容。")}
        </p>
        {dialog.refreshed && <p role="status">{t("文件已变化，请重新审阅。")}</p>}
        <div className="write-actions">
          <button id="write-allow" type="button" onClick={() => onAnswer(true)}>
            {t("允许这次")}
          </button>
          <button id="write-deny" type="button" onClick={() => onAnswer(false)}>
            {t("拒绝")}
          </button>
        </div>
      </section>
    );
  }
  return (
    <section id="interaction" className="interaction" aria-label={t("Pi 请求")}>
      <strong id="dialog-title">{dialog.title}</strong>
      <div id="dialog-fields">
        {dialog.method === "select"
          ? dialog.options.map((option) => (
              <button key={option} type="button" onClick={() => onAnswer(option)}>
                {option}
              </button>
            ))
          : null}
        {dialog.method === "confirm" ? (
          <>
            <p>{dialog.message}</p>
            <button type="button" onClick={() => onAnswer(true)}>
              {t("确认")}
            </button>
            <button type="button" onClick={() => onAnswer(false)}>
              {t("拒绝")}
            </button>
          </>
        ) : null}
        {dialog.method === "input" ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const field = new FormData(event.currentTarget).get("value");
              onAnswer(typeof field === "string" ? field : "");
            }}
          >
            <input name="value" aria-label={dialog.title} placeholder={dialog.placeholder ?? ""} />
            <button type="submit">{t("提交")}</button>
          </form>
        ) : null}
        {dialog.method === "editor" ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const field = new FormData(event.currentTarget).get("value");
              onAnswer(typeof field === "string" ? field : "");
            }}
          >
            <textarea name="value" aria-label={dialog.title} defaultValue={dialog.prefill ?? ""} />
            <button type="submit">{t("提交")}</button>
          </form>
        ) : null}
        <button type="button" onClick={() => onAnswer(null)}>
          {t("取消")}
        </button>
      </div>
    </section>
  );
}
