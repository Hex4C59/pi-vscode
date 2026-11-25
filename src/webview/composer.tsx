// 输入区：Enter 提交、Shift+Enter 换行，输入法组词期间不提交。
import type { KeyboardEvent } from "react";

/** 只有不按修饰键、已完成组词的回车才提交。 */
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

export type ComposerProps = {
  draft: string;
  /** 只有会话空闲且草稿非空时才允许发送。 */
  canSend: boolean;
  canStop: boolean;
  onDraftChange(draft: string): void;
  onSubmit(): void;
  onStop(): void;
};

/** 受控输入区；草稿由页面状态持有，组件不缓存副本。 */
export function Composer({
  draft,
  canSend,
  canStop,
  onDraftChange,
  onSubmit,
  onStop,
}: ComposerProps) {
  const submit = () => {
    if (canSend && draft.trim()) onSubmit();
  };
  return (
    <form
      id="composer"
      className="composer"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <textarea
        id="prompt"
        rows={3}
        aria-label="提问内容"
        placeholder="描述你的任务…"
        value={draft}
        onChange={(event) => onDraftChange(event.target.value)}
        onKeyDown={(event: KeyboardEvent<HTMLTextAreaElement>) => {
          if (
            !shouldSubmit({
              key: event.key,
              shiftKey: event.shiftKey,
              // React 的合成事件没有 isComposing，用原生事件判断组词。
              isComposing: event.nativeEvent.isComposing,
              keyCode: event.keyCode,
            })
          )
            return;
          event.preventDefault();
          submit();
        }}
      />
      <div className="actions">
        <button id="stop" type="button" hidden={!canStop} onClick={onStop}>
          停止
        </button>
        <button
          id="send"
          type="submit"
          title="Enter 发送 · Shift+Enter 换行"
          disabled={!canSend || !draft.trim()}
        >
          发送
        </button>
      </div>
    </form>
  );
}
