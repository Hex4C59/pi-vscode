// 沙盒审批测试插件：按 permissions 插件的 RPC 格式发起选择并报告收到的原值。
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export const sandboxCommand =
  "pwd\nprintf 'Reason: literal'\nprintf second\nprintf third\nprintf fourth";
export function sandboxTitle(command = sandboxCommand) {
  return [
    "Bash outside sandbox",
    'Working directory: "/project"',
    "Command: " + JSON.stringify(command),
    "Reason: Inspect the build output.",
    "Scope: One execution outside the sandbox with the Pi user's filesystem and network permissions. Sandbox settings stay unchanged. Command timeout: 30s.",
    "Allow once applies only to this invocation. Later commands require new approval.",
  ].join("\n");
}

export default function (pi: ExtensionAPI) {
  pi.registerCommand("fixture-sandbox-approval", {
    description: "Review sandbox approval",
    handler: async (_, ctx) => {
      const value = await ctx.ui.select(sandboxTitle(), ["Allow once", "Deny"]);
      ctx.ui.notify("Sandbox result: " + String(value), "info");
    },
  });
}
