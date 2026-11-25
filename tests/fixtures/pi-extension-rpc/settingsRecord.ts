// 设置测试扩展：把 Pi 当前会话、模型和推理档位追加到 JSONL，供桌面用例独立核对。
import { appendFile } from "node:fs/promises";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

export const settingsRecordEnv = "PI_E2E_SETTINGS_RECORD";

export interface SettingsRecord {
  sessionId: string;
  model?: { provider: string; id: string };
  thinkingLevel: string;
}

/** 记录当前生效值；设置和切换会话后都以这里的数据为准。 */
export default function settingsRecord(pi: ExtensionAPI) {
  const record = async (ctx: ExtensionContext) => {
    const file = process.env[settingsRecordEnv];
    if (!file) throw new Error(`请设置 ${settingsRecordEnv}`);
    const value: SettingsRecord = {
      sessionId: ctx.sessionManager.getSessionId(),
      ...(ctx.model ? { model: { provider: ctx.model.provider, id: ctx.model.id } } : {}),
      thinkingLevel: ctx.thinkingLevel ?? "off",
    };
    await appendFile(file, `${JSON.stringify(value)}\n`);
  };

  pi.on("session_start", (_event, ctx) => record(ctx));
  pi.on("model_select", (_event, ctx) => record(ctx));
  pi.on("thinking_level_select", (_event, ctx) => record(ctx));
}
