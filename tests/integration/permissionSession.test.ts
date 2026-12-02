// 权限入口测试：只在会话空闲且加载了命令时执行。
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
    expect(f.submissions).toEqual([]);
    f.launches[0].emit({ type: "agent_settled", aborted: false });
    f.open();
    await flushPermissions();
    expect(f.submissions).toEqual(["/permissions"]);
    expect(f.session.getSnapshot().entries).toEqual(before.entries);
  } finally {
    await f.close();
  }
});
