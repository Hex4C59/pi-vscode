// 会话测试扩展：用工作区标记控制 Pi 何时确认新会话。
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function holdNewSession(pi: ExtensionAPI) {
  pi.on("session_before_switch", async (event, ctx) => {
    const hold = join(ctx.cwd, "hold-new-session");
    if (event.reason !== "new" || !existsSync(hold)) return;
    writeFileSync(join(ctx.cwd, "new-session-requested"), "ready");
    while (existsSync(hold)) await delay(40);
  });
}
