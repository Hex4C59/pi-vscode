// 模型与工具测试扩展：注册固定 provider、模型和工具，并在工具结果钩子里发通知。
import { readFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

export const toolProvider = "fixture-ext";
export const toolModel = "fixture-tool-model";
export const toolThinkingModel = "fixture-tool-thinking-model";
export const toolName = "fixture_rpc_tool";
export const toolResultText = "AC-05 工具结果";
export const toolNotifyText = "AC-05 钩子通知";
export const toolPrompt = "AC-05 调用扩展工具";
export const toolReplyText = "AC-05 固定回复";

/** 桌面用例把回环模型地址写进这个文件，扩展启动时读出来当 baseUrl。 */
export const toolModelUrlEnv = "PI_E2E_MODEL_URL_FILE";

/** 注册扩展 provider 与工具；工具跑完时用钩子发一条通知。 */
export default function modelTool(pi: ExtensionAPI) {
  const baseUrl = readFileSync(process.env[toolModelUrlEnv] ?? "", "utf8").trim();
  pi.registerProvider(toolProvider, {
    baseUrl,
    api: "openai-completions",
    apiKey: "e2e-placeholder",
    models: [
      {
        id: toolModel,
        name: toolModel,
        reasoning: false,
        input: ["text"],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: 128_000,
        maxTokens: 4_096,
      },
      {
        id: toolThinkingModel,
        name: toolThinkingModel,
        reasoning: true,
        thinkingLevelMap: {
          off: "none",
          low: "low",
          medium: "medium",
          high: "high",
          xhigh: "xhigh",
          max: "max",
          minimal: null,
        },
        input: ["text"],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: 128_000,
        maxTokens: 4_096,
      },
    ],
  });

  pi.registerTool({
    name: toolName,
    label: toolName,
    description: "AC-05 固定结果的测试工具",
    parameters: Type.Object({ text: Type.String({ description: "任意文本" }) }),
    async execute() {
      return { content: [{ type: "text" as const, text: toolResultText }], details: {} };
    },
  });

  pi.on("tool_result", async (event, ctx) => {
    if (event.toolName === toolName) ctx.ui.notify(toolNotifyText, "info");
  });
}
