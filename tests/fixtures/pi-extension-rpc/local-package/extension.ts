// 本地包测试扩展：命令名和结果都与项目扩展不同，用来核对来源区分。
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export const packageCommand = "fixture-package-command";
export const packageCommandDescription = "本地包提供的测试命令";
export const packageCommandResult = "AC-04 本地包命令已完成";

/** 注册本地包来源的测试命令。 */
export default function localPackage(pi: ExtensionAPI) {
  pi.registerCommand(packageCommand, {
    description: packageCommandDescription,
    handler: async (_args, ctx) => {
      ctx.ui.notify(packageCommandResult, "info");
    },
  });
}
