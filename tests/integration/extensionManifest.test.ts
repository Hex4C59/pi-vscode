// 扩展清单测试：核对 VS Code 入口、菜单位置和随包图标。
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";

type ExtensionManifest = {
  contributes?: {
    commands?: Array<{
      command: string;
      icon?: { light: string; dark: string };
    }>;
    menus?: Record<string, Array<{ command: string; group?: string }>>;
  };
};

test("MANIFEST-01 编辑器标题栏注册带主题图标的 Pi 入口", () => {
  const manifest = JSON.parse(readFileSync(resolve("package.json"), "utf8")) as ExtensionManifest;
  const command = manifest.contributes?.commands?.find(({ command }) => command === "pi.start");

  expect(command?.icon).toEqual({
    light: "media/pi-light.svg",
    dark: "media/pi-dark.svg",
  });
  expect(manifest.contributes?.menus?.["editor/title"] ?? []).toContainEqual({
    command: "pi.start",
    group: "navigation",
  });
  expect(existsSync(resolve(command!.icon!.light))).toBe(true);
  expect(existsSync(resolve(command!.icon!.dark))).toBe(true);
});
