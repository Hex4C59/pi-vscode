// 编辑器诊断：选取覆盖主光标行的一条诊断，保存当时的等级、消息和整行文本。
import { t } from "../../shared/i18n";
import type { SidebarDiagnosticReference } from "../../contracts/sidebar";
import { diagnosticLabels } from "../../shared/reference";
import type { SelectionLocation } from "./selection";

export type DiagnosticSnapshot = Omit<SidebarDiagnosticReference, "id" | "kind" | "path"> & {
  file: string;
};
export interface DiagnosticCandidate {
  range: Pick<SelectionLocation, "start" | "end">;
  severity: 0 | 1 | 2 | 3;
  message: string;
}
export interface DiagnosticEditor {
  file: string;
  line: number;
  readonly version: number;
  readLines(first: number, last: number): string;
}
const severityNames = ["Error", "Warning", "Information", "Hint"] as const;
function lastLine({ start, end }: DiagnosticCandidate["range"]) {
  return end.character === 0 && end.line > start.line ? end.line - 1 : end.line;
}

/** 只对光标行的候选排序，保留提供方报告的原文和位置。 */
export function diagnosticChoices(items: readonly DiagnosticCandidate[], line: number) {
  return items
    .filter(({ range }) => range.start.line <= line && line <= lastLine(range))
    .sort(
      (a, b) =>
        a.severity - b.severity ||
        a.range.start.line - b.range.start.line ||
        a.range.start.character - b.range.start.character,
    )
    .map((diagnostic) => ({
      label: `${t(diagnosticLabels[severityNames[diagnostic.severity]])} · ${diagnostic.range.start.line + 1}:${diagnostic.range.start.character + 1}`,
      detail: diagnostic.message,
      diagnostic,
    }));
}

/** 选择期间文档若已修改，请用户重新选择，避免旧诊断配上新代码。 */
export async function pickDiagnostic(
  editor: DiagnosticEditor,
  items: readonly DiagnosticCandidate[],
  choose: (
    choices: ReturnType<typeof diagnosticChoices>,
  ) => PromiseLike<ReturnType<typeof diagnosticChoices>[number] | undefined>,
): Promise<DiagnosticSnapshot | undefined> {
  const choices = diagnosticChoices(items, editor.line);
  if (!choices.length) throw new Error(t("光标所在行没有诊断。"));
  const version = editor.version;
  const selected = choices.length === 1 ? choices[0] : await choose(choices);
  if (!selected) return;
  if (editor.version !== version) throw new Error(t("文件已经变化，请重新选择诊断。"));
  const { range, severity, message } = selected.diagnostic;
  const last = lastLine(range);
  return {
    file: editor.file,
    startLine: range.start.line + 1,
    endLine: last + 1,
    severity: severityNames[severity],
    message,
    codeText: editor.readLines(range.start.line, last),
  };
}
