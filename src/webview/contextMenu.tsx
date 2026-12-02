// 添加菜单：在输入框旁选择上下文或扩展命令。
import { t } from "../shared/i18n";
import { useRef, type ReactNode } from "react";

/** 原生弹出层负责外部点击与 Escape，选择后收回并交给工作台。 */
export function ContextMenu({ children }: { children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  return (
    <>
      <button
        id="context-toggle"
        className="quiet icon-button"
        type="button"
        popoverTarget="context-options"
        aria-label={t("添加上下文或命令")}
        title={t("添加上下文或命令")}
      >
        <span className="icon i-plus" aria-hidden="true" />
      </button>
      <div
        id="context-options"
        ref={panel}
        popover="auto"
        role="group"
        aria-label={t("添加上下文或命令")}
        onClick={(event) => {
          if (event.target instanceof Element && event.target.closest("button"))
            panel.current?.hidePopover();
        }}
      >
        {children}
      </div>
    </>
  );
}
