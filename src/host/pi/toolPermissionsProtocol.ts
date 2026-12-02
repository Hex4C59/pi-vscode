// 工具权限协议：解析插件请求的工具审批及其调用标识。
import type { AgentToolApproval } from "../../session/agentPort";

export const toolApprovalTitle = "pi-vscode.tool-approval";

/** 拒绝无法关联调用或无法展示参数的工具确认。 */
export function parseToolApproval(message: string): AgentToolApproval | undefined {
  let value: unknown;
  try {
    value = JSON.parse(message);
  } catch {
    return undefined;
  }
  if (!value || typeof value !== "object") return undefined;
  const approval = value as Partial<AgentToolApproval>;
  if (
    typeof approval.callId === "string" &&
    typeof approval.tool === "string" &&
    typeof approval.input === "string"
  ) {
    return approval as AgentToolApproval;
  }
}
