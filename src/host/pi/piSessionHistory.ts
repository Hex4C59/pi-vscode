// 会话目录适配：用 Pi SDK 查询当前工作目录的会话列表。
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { SessionManager, SettingsManager } from "@earendil-works/pi-coding-agent";
import type { SessionHistory, SessionSummary } from "../../session/sessionHistory";

function expandHome(path: string): string {
  if (path === "~") return homedir();
  if (path.startsWith("~/") || path.startsWith("~\\")) return join(homedir(), path.slice(2));
  return path;
}

/** 按 CLI 的优先级找出会话目录；相对路径按 Pi 的工作目录解析。 */
function resolveSessionDir(cwd: string): string | undefined {
  const configured =
    process.env.PI_CODING_AGENT_SESSION_DIR?.trim() || SettingsManager.create(cwd).getSessionDir();
  if (!configured) return undefined;
  const expanded = expandHome(configured);
  return isAbsolute(expanded) ? expanded : resolve(cwd, expanded);
}

/** 用官方 SessionManager 读取当前工作目录的会话，排序和旧格式迁移交给 SDK。 */
export function createPiSessionHistory(cwd: string): SessionHistory {
  return {
    async list(): Promise<SessionSummary[]> {
      const sessions = await SessionManager.list(cwd, resolveSessionDir(cwd));
      return sessions.map(({ path, id, name, firstMessage, messageCount, modified }) => ({
        path,
        id,
        ...(name ? { name } : {}),
        firstMessage,
        messageCount,
        modified: modified.toISOString(),
      }));
    },
  };
}
