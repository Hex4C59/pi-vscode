// 集成测试：会话目录查询沿用 Pi SDK 的解析和排序。
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { afterEach, expect, test, vi } from "vitest";
import { createPiSessionHistory } from "../../src/host/pi/piSessionHistory";

const message = (text: string) => ({ role: "user" as const, content: text, timestamp: Date.now() });
const pause = () => new Promise((resolve) => setTimeout(resolve, 5));

afterEach(() => vi.unstubAllEnvs());

test("HISTORY-01 返回当前目录的会话名称、首条消息与最近修改顺序", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-history-"));
  const cwd = join(root, "workspace");
  const other = join(root, "other");
  const sessions = join(root, "sessions");
  await Promise.all([mkdir(cwd), mkdir(other), mkdir(sessions)]);
  try {
    vi.stubEnv("PI_CODING_AGENT_SESSION_DIR", sessions);

    const older = SessionManager.create(cwd, sessions);
    older.appendMessage(message("第一条会话"));
    older.appendSessionInfo("旧会话");
    await pause();

    const newer = SessionManager.create(cwd, sessions);
    newer.appendMessage(message("第二条会话"));
    await pause();

    const elsewhere = SessionManager.create(other, sessions);
    elsewhere.appendMessage(message("别的工作区"));

    const listed = await createPiSessionHistory(cwd).list();
    expect(listed.map((session) => session.name ?? session.firstMessage)).toEqual([
      "第二条会话",
      "旧会话",
    ]);
    expect(listed[1]).toMatchObject({
      id: older.getSessionId(),
      name: "旧会话",
      firstMessage: "第一条会话",
      messageCount: 1,
    });
    expect(new Date(listed[0].modified).toISOString()).toBe(listed[0].modified);
    expect(listed.some((session) => session.path.includes("别的工作区"))).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
