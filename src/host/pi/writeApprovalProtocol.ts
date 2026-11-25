// 审批协议：在 Pi 的确认消息里携带宿主需要的文件快照。
import { isAbsolute } from "node:path";
import type { AgentWritePreview } from "../../session/agentPort";

export const writeApprovalTitle = "pi-vscode.write-approval";
export const writeApprovalStatusKey = "pi-vscode.write-approval.ready";

/** 拒绝无法关联到真实审批的确认内容。 */
export function parseWritePreview(message: string): AgentWritePreview | undefined {
  let value: unknown;
  try {
    value = JSON.parse(message);
  } catch {
    return undefined;
  }
  if (!value || typeof value !== "object") return undefined;
  const preview = value as Partial<AgentWritePreview>;
  if (
    (preview.tool === "edit" || preview.tool === "write") &&
    typeof preview.callId === "string" &&
    typeof preview.path === "string" &&
    isAbsolute(preview.path) &&
    (typeof preview.before === "string" || preview.before === null) &&
    typeof preview.after === "string" &&
    typeof preview.refreshed === "boolean"
  ) {
    return preview as AgentWritePreview;
  }
}
