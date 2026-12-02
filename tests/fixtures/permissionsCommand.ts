// 测试用 Pi 扩展：返回自定义权限名，通过标准 UI 报告会话状态。
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
export default function (pi: ExtensionAPI) {
  let mode = "ask";
  pi.on("session_start", (_, ctx) => ctx.ui.setStatus("permissions", "Permissions: " + mode));
  pi.registerCommand("permissions", {
    description: "Choose tool permissions",
    handler: async (_, ctx) => {
      const choice = await ctx.ui.select("Select permission mode", ["ask", "review-next"]);
      if (choice) {
        mode = choice;
        ctx.ui.setStatus("permissions", "Permissions: " + mode);
      }
    },
  });
}
