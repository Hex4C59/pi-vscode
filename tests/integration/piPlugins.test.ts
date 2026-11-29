// Pi 插件客户端测试：核对作用域请求、错误保留和 worker 调用串行化。
import { expect, test, vi } from "vitest";
import {
  PiPlugins,
  type PiPluginRunner,
  type PiPluginWorkerOperation,
} from "../../src/host/pi/piPlugins";
import type { SidebarPluginsSnapshot } from "../../src/contracts/sidebar";

function fixture(workspaceAvailable = true) {
  let snapshot: SidebarPluginsSnapshot = {
    workspaceAvailable,
    packages: [
      {
        source: "npm:user-plugin",
        scope: "user",
        filtered: false,
        installedPath: "/agent/npm/user-plugin",
      },
      {
        source: "./project-plugin",
        scope: "project",
        filtered: true,
        installedPath: "/workspace/project-plugin",
      },
    ],
  };
  const run = vi.fn<PiPluginRunner>(async (operation) => {
    if (operation.type === "install") {
      snapshot = {
        ...snapshot,
        packages: [
          ...snapshot.packages,
          { source: operation.source, scope: operation.scope, filtered: false },
        ],
      };
    }
    if (operation.type === "remove") {
      const packages = snapshot.packages.filter(
        (item) => item.source !== operation.source || item.scope !== operation.scope,
      );
      if (packages.length === snapshot.packages.length)
        throw new Error(`未找到要移除的 Pi 插件：${operation.source}`);
      snapshot = { ...snapshot, packages };
    }
    return structuredClone(snapshot);
  });
  return { run, service: new PiPlugins({ run, workspaceAvailable }) };
}

test("PLUGINS-01 读取 Pi 的用户级和项目级包清单", async () => {
  const { service, run } = fixture();

  await expect(service.read()).resolves.toEqual({
    workspaceAvailable: true,
    packages: [
      {
        source: "npm:user-plugin",
        scope: "user",
        filtered: false,
        installedPath: "/agent/npm/user-plugin",
      },
      {
        source: "./project-plugin",
        scope: "project",
        filtered: true,
        installedPath: "/workspace/project-plugin",
      },
    ],
  });
  expect(run).toHaveBeenCalledWith({ type: "read" });
});

test("PLUGINS-02 安装与移除把来源和作用域原样交给 worker", async () => {
  const { service, run } = fixture();

  const installed = await service.install("git:https://example.test/pi-tools.git", "project");
  expect(run).toHaveBeenCalledWith({
    type: "install",
    source: "git:https://example.test/pi-tools.git",
    scope: "project",
  });
  expect(installed.packages).toContainEqual(
    expect.objectContaining({
      source: "git:https://example.test/pi-tools.git",
      scope: "project",
    }),
  );

  const removed = await service.remove("npm:user-plugin", "user");
  expect(run).toHaveBeenCalledWith({
    type: "remove",
    source: "npm:user-plugin",
    scope: "user",
  });
  expect(removed.packages).not.toContainEqual(
    expect.objectContaining({ source: "npm:user-plugin", scope: "user" }),
  );
});

test("PLUGINS-03 无工作区时拒绝项目级写入，worker 失败后仍可重试", async () => {
  const unavailable = fixture(false);
  await expect(unavailable.service.install("./plugin", "project")).rejects.toThrow(
    "请先打开工作区",
  );
  expect(unavailable.run).not.toHaveBeenCalled();

  const available = fixture();
  await expect(available.service.remove("npm:missing", "user")).rejects.toThrow(
    "未找到要移除的 Pi 插件",
  );
  await expect(available.service.read()).resolves.toMatchObject({ packages: { length: 2 } });
});

test("PLUGINS-04 更新与其他写操作串行执行", async () => {
  const { service, run } = fixture();
  let finishInstall!: () => void;
  vi.mocked(run).mockImplementationOnce(
    (operation: PiPluginWorkerOperation) =>
      new Promise<SidebarPluginsSnapshot>((resolve) => {
        expect(operation.type).toBe("install");
        finishInstall = () => resolve({ workspaceAvailable: true, packages: [] });
      }),
  );

  const install = service.install("npm:slow-plugin", "user");
  const update = service.update();
  await new Promise((resolve) => setImmediate(resolve));
  expect(run).toHaveBeenCalledTimes(1);

  finishInstall();
  await install;
  await update;
  expect(run).toHaveBeenNthCalledWith(2, { type: "update" });
});
