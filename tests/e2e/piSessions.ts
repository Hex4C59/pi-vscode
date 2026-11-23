// 桌面证据：从 Pi SDK 和独立 agent 目录核对当前会话文件。
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { SessionManager } from "@earendil-works/pi-coding-agent";

type DesktopSessions = { workspace: string; agentDir: string };

/** 读取该桌面实例的 Pi 会话；SDK 的 agent 根目录由环境变量决定。 */
export async function listPiSessions(desktop: DesktopSessions) {
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = desktop.agentDir;
  try {
    return await SessionManager.list(desktop.workspace);
  } finally {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
  }
}

/** 统计 agent 目录下的 JSONL 文件，重载前后用于确认没有新建会话。 */
export async function sessionFiles(desktop: DesktopSessions) {
  const root = join(desktop.agentDir, "sessions");
  const files = await readdir(root, { recursive: true }).catch(() => []);
  return files.filter((file) => file.endsWith(".jsonl")).map((file) => join(root, file));
}
