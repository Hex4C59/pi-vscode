// 插件设置桌面用例：核对 Pi 包清单、作用域写入和窄栏布局。
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { expect } from "vitest";
import { until } from "./cdp";
import { scenario } from "./scenario";

function packageManifest(name: string) {
  return JSON.stringify({ name, version: "0.0.0", pi: { extensions: [] } });
}

scenario(
  "E2E-12",
  "在设置页管理用户级和项目级 Pi 插件",
  async ({ ui, desktop, directory, artifacts, step }) => {
    const userPlugin = join(directory, "user-plugin");
    const installPlugin = join(directory, "installed-plugin");
    const projectPlugin = "./project-plugin";
    const resolveSource = (plugin: { source: string; scope: string }) =>
      resolve(
        plugin.scope === "user" ? desktop.agentDir : join(desktop.workspace, ".pi"),
        plugin.source,
      );

    await step("打开设置并核对插件清单取代模型设置", async () => {
      await ui.openSettings();
      const plugins = await ui.view<Array<{ source: string; scope: string }>>(
        `[...d.querySelectorAll('.plugin-row')].map(row => ({
          source: row.dataset.pluginSource,
          scope: row.dataset.pluginScope,
        }))`,
      );
      expect(plugins).toContainEqual({ source: userPlugin, scope: "user" });
      expect(plugins).toContainEqual({ source: projectPlugin, scope: "project" });
      expect(await ui.view(`!!d.querySelector('#settings-model-select')`)).toBe(false);
      expect(await ui.view(`!!d.querySelector('#settings-thinking-select')`)).toBe(false);
    });

    await step("在窄栏核对来源输入、工具栏和插件行不溢出", async () => {
      for (const width of [280, 320, 400]) {
        await ui.resizeSidebar(width);
        const layout = await ui.view<{ fits: boolean; rows: number }>(`(() => {
          const settings = d.querySelector('#settings').getBoundingClientRect();
          const elements = [...d.querySelectorAll('.plugin-install, .settings-section-heading, .plugin-row')];
          return {
            fits: d.documentElement.scrollWidth <= d.documentElement.clientWidth + 1 &&
              elements.every(element => {
                const box = element.getBoundingClientRect();
                return box.left >= settings.left - 1 && box.right <= settings.right + 1;
              }),
            rows: d.querySelectorAll('.plugin-row').length,
          };
        })()`);
        expect(layout).toEqual({ fits: true, rows: 2 });
        if (width === 280)
          artifacts.push(
            await desktop.screenshot(directory, "plugins-280.png", await ui.sidebarBounds()),
          );
      }
    });

    await step("安装用户级本地插件并核对 Pi 设置写入", async () => {
      await ui.click("#plugin-source");
      await ui.type(installPlugin);
      await ui.click("#plugin-install");
      // Pi 把绝对路径写入设置时保存为相对当前项目的来源，按解析后的路径核对。
      await until("用户级插件出现在清单", async () => {
        const plugins = await ui.view<Array<{ source: string; scope: string }>>(
          `[...d.querySelectorAll('.plugin-row')].map(row => ({
            source: row.dataset.pluginSource,
            scope: row.dataset.pluginScope,
          }))`,
        );
        return plugins.some(
          (plugin) => plugin.scope === "user" && resolveSource(plugin) === installPlugin,
        );
      });
      const settings = JSON.parse(await readFile(join(desktop.agentDir, "settings.json"), "utf8"));
      expect(
        settings.packages.map((source: string) => resolveSource({ source, scope: "user" })),
      ).toContain(installPlugin);
    });

    await step("移除项目级插件并核对只修改项目设置", async () => {
      await ui.click(`.plugin-row[data-plugin-source="${projectPlugin}"] .plugin-remove`);
      await until("项目级插件从清单消失", () =>
        ui.view(
          `![...d.querySelectorAll('.plugin-row')].some(row => row.dataset.pluginSource === ${JSON.stringify(projectPlugin)})`,
        ),
      );
      const projectSettings = JSON.parse(
        await readFile(join(desktop.workspace, ".pi", "settings.json"), "utf8"),
      );
      expect(projectSettings.packages).toEqual([]);
      expect(
        JSON.parse(await readFile(join(desktop.agentDir, "settings.json"), "utf8")).packages,
      ).toContain(userPlugin);
    });

    await step("移除用户级本地插件并保留原设置", async () => {
      const installed = await ui.view<Array<{ source: string; scope: string }>>(
        `[...d.querySelectorAll('.plugin-row')].map(row => ({
          source: row.dataset.pluginSource,
          scope: row.dataset.pluginScope,
        }))`,
      );
      const source = installed.find(
        (plugin) => plugin.scope === "user" && resolveSource(plugin) === installPlugin,
      )?.source;
      expect(source).toBeDefined();
      await ui.click(`.plugin-row[data-plugin-source=${JSON.stringify(source)}] .plugin-remove`);
      await until("用户级插件从清单消失", () =>
        ui.view(
          `![...d.querySelectorAll('.plugin-row')].some(row => row.dataset.pluginSource === ${JSON.stringify(source)})`,
        ),
      );
      const settings = JSON.parse(await readFile(join(desktop.agentDir, "settings.json"), "utf8"));
      expect(
        settings.packages.map((item: string) => resolveSource({ source: item, scope: "user" })),
      ).not.toContain(installPlugin);
    });

    await step("更新全部后保留清单并返回对话", async () => {
      await ui.click("#plugins-update");
      await until("插件更新完成", () =>
        ui.view(
          `!d.querySelector('#plugins-update')?.disabled && !d.querySelector('#plugins-error')`,
        ),
      );
      expect(await ui.view(`d.querySelectorAll('.plugin-row').length`)).toBe(1);
      artifacts.push(
        await desktop.screenshot(directory, "plugins-managed.png", await ui.sidebarBounds()),
      );
      await ui.backToChat();
      expect(await ui.view(`!!d.querySelector('#composer')?.checkVisibility()`)).toBe(true);
    });
  },
  {
    desktop: (directory) => ({
      async prepare({ workspace, agentDir }) {
        const userPlugin = join(directory, "user-plugin");
        const installPlugin = join(directory, "installed-plugin");
        const projectPlugin = join(workspace, ".pi", "project-plugin");
        const projectSettings = join(workspace, ".pi", "settings.json");
        const settingsPath = join(agentDir, "settings.json");
        const settings = JSON.parse(await readFile(settingsPath, "utf8"));
        await Promise.all([
          mkdir(userPlugin, { recursive: true }),
          mkdir(installPlugin, { recursive: true }),
          mkdir(projectPlugin, { recursive: true }),
        ]);
        await Promise.all([
          writeFile(join(userPlugin, "package.json"), packageManifest("e2e-user-plugin")),
          writeFile(join(installPlugin, "package.json"), packageManifest("e2e-installed-plugin")),
          writeFile(join(projectPlugin, "package.json"), packageManifest("e2e-project-plugin")),
          writeFile(
            settingsPath,
            JSON.stringify({
              ...settings,
              defaultProjectTrust: "always",
              packages: [userPlugin],
            }),
          ),
          writeFile(projectSettings, JSON.stringify({ packages: ["./project-plugin"] })),
        ]);
      },
    }),
  },
);
