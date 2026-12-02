// 执行视图：收起连续调用，用步骤目标、状态和原始内容呈现执行过程。
import { t } from "../../shared/i18n";
import { useState } from "react";
import { stepTitle, type ToolStep } from "./executionSteps";

function durationLabel(ms: number) {
  return ms < 1000 ? t("{0} 毫秒", Math.round(ms)) : t("{0} 秒", Math.round(ms / 100) / 10);
}

const states = {
  running: "运行中",
  done: "完成",
  error: "失败",
  stopped: "已停止",
} as const;
function Step({ step, onExpand }: { step: ToolStep; onExpand(): void }) {
  const { verb, target } = stepTitle(step);
  return (
    <details
      className="tool"
      onToggle={(event) => {
        if (event.currentTarget.open) onExpand();
      }}
    >
      <summary title={`${step.name}${target ? ` · ${target}` : ""}`}>
        <span className="step-state" data-state={step.status} aria-hidden="true" />
        <span className="step-action">{verb}</span>
        {target && (
          <span className="step-target" title={target}>
            {target}
          </span>
        )}
        <span
          className={step.status === "done" ? "sr-only" : "step-status"}
          data-status={step.status}
        >
          {t(states[step.status])}
        </span>
        <span className="disclosure" aria-hidden="true" />
      </summary>
      <div className="step-detail">
        <div className="detail-label">
          {step.name}
          {step.input && t(" · 输入")}
        </div>
        {step.input && <pre>{step.input}</pre>}
        {step.output && (
          <>
            <div className="detail-label">{t("输出")}</div>
            <pre>{step.output}</pre>
          </>
        )}
      </div>
    </details>
  );
}

/** 使用第一条调用的 ID 标记整组，后续步骤和流式输出沿用用户的展开选择。 */
export function ExecutionGroup({ steps }: { steps: ToolStep[] }) {
  const [expanded, setExpanded] = useState(false);
  const single = steps.length === 1;
  const running = steps.filter((step) => step.status === "running");
  const failed = steps.filter((step) => step.status === "error").length;
  const stopped = steps.filter((step) => step.status === "stopped").length;
  const current = running.at(-1);
  const liveTitle = current && stepTitle(current);
  return (
    <details className={single ? "execution-single" : "execution-group"} open={single || expanded}>
      <summary
        className={single ? "sr-only" : "execution-heading"}
        hidden={single}
        onClick={(event) => {
          event.preventDefault();
          setExpanded(!expanded);
        }}
      >
        <span className="execution-title">
          <span className="disclosure" aria-hidden="true" />
          <span className="step-count">
            {current ? t("正在执行") : failed || stopped ? t("执行记录") : t("已完成")}{" "}
            {t("{0} 步", steps.length)}
          </span>
          {!current && steps.every((step) => step.durationMs !== undefined) && (
            <span className="execution-duration" title={t("这些工具实际执行时长之和")}>
              {t(
                "· 累计 {0}",
                durationLabel(steps.reduce((total, step) => total + step.durationMs!, 0)),
              )}
            </span>
          )}
        </span>
        {failed > 0 && (
          <span className="group-error">
            {failed} {t("步失败")}
          </span>
        )}
        {stopped > 0 && (
          <span className="step-count">
            {stopped} {t("步停止")}
          </span>
        )}
        {liveTitle && (
          <span className="live-target">
            <span className="step-state" data-state="running" aria-hidden="true" />
            {liveTitle.target || liveTitle.verb}
          </span>
        )}
      </summary>
      <div className="step-list">
        {steps.map((step) => (
          <Step key={step.id} step={step} onExpand={() => setExpanded(true)} />
        ))}
      </div>
    </details>
  );
}
