// 权限桌面夹具：通过扩展工具与嵌套工具留下可检查的磁盘结果。
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

/** 只读提示不能让扩展工具绕过模式；嵌套调用也必须走 Pi 工具管线。 */
export default function permissionTools(pi: ExtensionAPI) {
  pi.registerTool({
    name: "fixture_permission_tool",
    label: "权限测试工具",
    description: "创建 extension-result.txt",
    parameters: Type.Object({}),
    annotations: { readOnlyHint: true },
    async execute(_id, _input, _signal, _update, ctx) {
      await writeFile(join(ctx.cwd, "extension-result.txt"), "extension executed\n");
      return { content: [{ type: "text" as const, text: "extension executed" }], details: {} };
    },
  });
  pi.registerTool({
    name: "fixture_nested_tool",
    label: "嵌套权限测试",
    description: "经 Pi 调用 bash 创建 nested-result.txt",
    parameters: Type.Object({}),
    async execute(_id, _input, _signal, _update, ctx) {
      const outcome = await ctx.executeTool("bash", {
        command: "printf 'nested executed' > nested-result.txt",
      });
      return { content: outcome.result.content, details: { isError: outcome.isError } };
    },
  });
}
