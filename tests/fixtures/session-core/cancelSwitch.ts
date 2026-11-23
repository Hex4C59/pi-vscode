// 会话测试扩展：让 Pi 在恢复会话前取消切换，供 AC-04 使用。
import { appendFileSync, existsSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export const cancelSwitchMarker = "cancel-switch";
export const cancelSwitchLog = "cancel-switch.jsonl";

/** 工作区出现标记文件时取消恢复，新会话路径不受影响。 */
export default function cancelSwitch(pi: ExtensionAPI) {
  pi.on("session_before_switch", async (event) => {
    if (event.reason !== "resume") return;
    appendFileSync(
      cancelSwitchLog,
      `${JSON.stringify({ reason: event.reason, target: event.targetSessionFile })}\n`,
    );
    if (existsSync(cancelSwitchMarker)) return { cancel: true };
  });
}
