// 工具权限协议：约定会话模式、就绪状态和通用工具确认的消息内容。
import type { AgentToolApproval, ToolPermissionMode } from "../../session/agentPort";

export const permissionModeEnv = "PI_VSCODE_PERMISSION_MODE";
export const toolPermissionsStatusKey = "pi-vscode.tool-permissions.mode";
export const toolApprovalTitle = "pi-vscode.tool-approval";

/** 只接受侧栏提供的三种工具权限模式。 */
export function isPermissionMode(value: unknown): value is ToolPermissionMode {
  return value === "read_only" || value === "confirm" || value === "auto";
}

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
