// 待答提示：按 Pi 的请求 ID 显示一种对话框，回答一次后由宿主关闭。
import type { SidebarDialog } from "../contracts/sidebar";

export type DialogViewProps = {
  dialog?: SidebarDialog;
  onAnswer(value: string | boolean | null): void;
};

/** 四种 Pi 提示各自收集回答；取消统一送 null。 */
export function DialogView({ dialog, onAnswer }: DialogViewProps) {
  if (!dialog) return null;
  return (
    <section id="interaction" className="interaction" aria-label="Pi 请求">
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
              确认
            </button>
            <button type="button" onClick={() => onAnswer(false)}>
              拒绝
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
            <button type="submit">提交</button>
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
            <button type="submit">提交</button>
          </form>
        ) : null}
        <button type="button" onClick={() => onAnswer(null)}>
          取消
        </button>
      </div>
    </section>
  );
}
