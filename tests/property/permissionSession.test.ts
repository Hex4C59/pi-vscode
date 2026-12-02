// 权限发现属性测试：只有插件注册的准确命令名才能产生入口。
import fc from "fast-check";
import { expect, test } from "vitest";
import { flushPermissions, permissionSession } from "../fixtures/permissionSession";
test("PERMISSION-P02 权限入口跟随当前连接的命令目录", async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(fc.oneof(fc.string(), fc.constant("permissions"))), async (names) => {
      const fixture = permissionSession(names);
      try {
        await fixture.session.connect();
        await flushPermissions();
        expect(fixture.session.getSnapshot().status.hasPermissionsCommand).toBe(
          names.includes("permissions"),
        );
        await fixture.session.dispose();
        expect(fixture.session.getSnapshot().status.hasPermissionsCommand).toBe(false);
      } finally {
        await fixture.close();
      }
    }),
  );
});
