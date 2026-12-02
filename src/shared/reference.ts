// 引用规则：宿主与侧栏共用的限额、诊断标签和引用文案。
import { t, type MessageKey } from "./i18n";
import type { DiagnosticSeverity, SidebarReference } from "../contracts/sidebar";

/** 一次提问可以携带的引用上限。 */
export const maxReferences = 4;

/** 单张图片附件的字节上限。 */
export const maxImageBytes = 5 * 1024 * 1024;

export const diagnosticLabels: Record<DiagnosticSeverity, MessageKey> = {
  Error: "错误",
  Warning: "警告",
  Information: "信息",
  Hint: "提示",
};

/** 提问与引用列表使用相同的相对路径、行号和文件名标签。 */
export function referenceLabel(reference: SidebarReference) {
  if (reference.kind === "image") return reference.name;
  if (reference.kind === "file") return reference.path;
  const { path, startLine, endLine } = reference;
  const location =
    startLine === endLine ? `${path}:${startLine}` : `${path}:${startLine}-${endLine}`;
  return reference.kind === "diagnostic"
    ? `${location} · ${t(diagnosticLabels[reference.severity])}`
    : location;
}
