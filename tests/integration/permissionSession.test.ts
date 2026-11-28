// 权限会话集成测试：从页面选择模式，检查退出、恢复和失败重连。
import { expect, test } from "vitest";
import { flushPermissions, permissionSession } from "../fixtures/permissionSession";

test("PERMISSION-01 默认确认模式，空闲切换等旧进程退出并保留历史", async () => {
  const f = permissionSession();
  try {
    await f.session.connect();
    expect(f.permissions()).toEqual({ selected: "confirm", applied: "confirm" });
    expect(f.launches[0].mode).toBe("confirm");
    f.launches[0].holdExit = true;
    f.change("read_only");
    await flushPermissions();
    expect(f.launches[0].disposed).toBe(true);
    expect(f.launches).toHaveLength(1);
    expect(f.permissions()).toEqual({ selected: "read_only", applied: undefined });
    expect(f.session.getSnapshot().status.actions.canPrompt).toBe(false);
    expect(f.session.getSnapshot().entries).toContainEqual(
      expect.objectContaining({ text: "保留历史" }),
    );
    // 页面在旧进程退出前再次请求连接，仍不能开启第二条连接。
    const reconnecting = f.session.connect();
    await flushPermissions();
    expect(f.launches).toHaveLength(1);
    f.launches[0].release();
    await reconnecting;
    await flushPermissions();
    expect(f.launches).toHaveLength(2);
    expect(f.launches[1]).toMatchObject({
      target: { kind: "file", path: "/sessions/a.jsonl" },
      mode: "read_only",
    });
    expect(f.permissions()).toEqual({ selected: "read_only", applied: "read_only" });
    expect(f.session.getSnapshot().status.session?.id).toBe("session-a");
    expect(f.session.getSnapshot().entries).toContainEqual(
      expect.objectContaining({ text: "保留历史" }),
    );
    expect(f.remembered).toEqual(["read_only"]);
    f.change("read_only");
    await flushPermissions();
    expect(f.launches).toHaveLength(2);
  } finally {
    await f.close();
  }
});

test("PERMISSION-02 启动失败保留选择与会话目标，重连后才显示生效", async () => {
  const f = permissionSession("confirm", false);
  try {
    await f.session.connect();
    f.failNext();
    f.change("auto");
    await flushPermissions();
    expect(f.permissions()).toEqual({ selected: "auto", applied: undefined });
    expect(f.session.getSnapshot().status.phase).toBe("offline");
    expect(f.session.getSnapshot().status.message).toContain("预设启动失败");
    await f.session.connect();
    expect(f.permissions()).toEqual({ selected: "auto", applied: "auto" });
    expect(f.launches.at(-1)).toMatchObject({
      target: { kind: "id", id: "session-a" },
      mode: "auto",
    });
  } finally {
    await f.close();
  }
});

test("PERMISSION-03 忙时和未知模式不重启，旧连接事件不覆盖当前状态", async () => {
  const f = permissionSession("read_only");
  try {
    await f.session.connect();
    f.launches[0].emit({ type: "agent_start" });
    f.change("auto");
    f.change("unknown");
    await flushPermissions();
    expect(f.launches).toHaveLength(1);
    expect(f.permissions()).toEqual({ selected: "read_only", applied: "read_only" });
    f.launches[0].emit({ type: "agent_settled", aborted: false });
    f.change("auto");
    await flushPermissions();
    expect(f.launches).toHaveLength(2);
    f.launches[0].emit({ type: "process_exit", message: "迟到退出" });
    f.launches[0].emit({ type: "agent_start" });
    expect(f.session.getSnapshot().status.phase).toBe("idle");
    expect(f.permissions()).toEqual({ selected: "auto", applied: "auto" });
  } finally {
    await f.close();
  }
});
