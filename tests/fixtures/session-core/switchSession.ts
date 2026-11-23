// 会话测试扩展：注册一条切换到另一条已保存会话的命令，供 AC-06 使用。
import { SessionManager } from "@earendil-works/pi-coding-agent";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export const switchCommand = "fixture-switch-session";
export const switchCommandDescription = "切换到另一条已保存会话";
export const switchNotify = "AC-06 已切换会话";

/** 选出与当前会话文件不同的最近会话并在命令里恢复。 */
export default function switchSession(pi: ExtensionAPI) {
  pi.registerCommand(switchCommand, {
    description: switchCommandDescription,
    handler: async (_args, ctx) => {
      const sessions = await SessionManager.list(ctx.cwd);
      const current = ctx.sessionManager.getSessionFile();
      const target = sessions.find((session) => session.path !== current);
      if (!target) {
        ctx.ui.notify("没有可切换的其它会话。", "warning");
        return;
      }
      await ctx.switchSession(target.path, {
        withSession: async (next) => {
          next.ui.notify(switchNotify, "info");
        },
      });
    },
  });
}
