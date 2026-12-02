// 权限入口测试：运行中与空闲时都通过 Pi 命令切换权限。
import { expect, test } from "vitest";
import { flushPermissions, permissionSession } from "../fixtures/permissionSession";

test("PERMISSION-01 权限菜单使用独立命令而且保持历史", async () => {
  const f = permissionSession(["permissions"]);
  try {
    await f.session.connect();
    await flushPermissions();
    const before = f.session.getSnapshot();
    f.launches[0].emit({ type: "agent_start" });
    f.open();
    f.open();
    expect(f.submissions).toEqual(["/permissions"]);
    await flushPermissions();
    expect(f.session.getSnapshot().status).toMatchObject({
      phase: "running",
      actions: { canStop: true, canChangeSettings: true, canManageSessions: false },
    });
    f.launches[0].emit({ type: "agent_settled", aborted: false });
    f.open();
    await flushPermissions();
    expect(f.submissions).toEqual(["/permissions", "/permissions"]);
    expect(f.session.getSnapshot().entries).toEqual(before.entries);
  } finally {
    await f.close();
  }
});
