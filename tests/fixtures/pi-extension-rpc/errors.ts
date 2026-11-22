// 错误测试扩展：注册一条必然抛错的命令，供 extension_error 断言使用。
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export const errorCommand = "fixture-error-command";
export const errorCommandDescription = "AC-06 必然失败的测试命令";
// Pi 会把 handler 抛出的错误原文放进 extension_error。
export const errorCommandMessage = "AC-06 预设失败文本 <fixture-error>";

/** 注册一条一运行就抛错的命令。 */
export default function errors(pi: ExtensionAPI) {
  pi.registerCommand(errorCommand, {
    description: errorCommandDescription,
    handler: async () => {
      throw new Error(errorCommandMessage);
    },
  });
}
