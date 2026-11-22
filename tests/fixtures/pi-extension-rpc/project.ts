// 项目测试扩展：注册一条名称、描述和结果都固定的命令，由 Pi 赋予项目来源。
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export const projectCommand = "fixture-project-command";
export const projectCommandDescription = "项目扩展提供的测试命令";
export const projectCommandResult = "AC-04 项目命令已完成";

/** 注册项目来源的测试命令。 */
export default function project(pi: ExtensionAPI) {
  pi.registerCommand(projectCommand, {
    description: projectCommandDescription,
    handler: async (_args, ctx) => {
      ctx.ui.notify(projectCommandResult, "info");
    },
  });
}
