// 组件测试：用 react-dom/server 核对会话控件与插件设置页的稳定定位和禁用规则。
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { SidebarStatus } from "../../src/contracts/sidebar";
import { SessionPicker } from "../../src/webview/sessionPicker";
import { SettingsView } from "../../src/webview/settingsView";

const idle: SidebarStatus = {
  phase: "idle",
  permissions: { selected: "confirm", applied: "confirm" },
  workspace: "fixture",
  session: { id: "session-a", name: "会话甲" },
  model: { provider: "fixture", id: "plain" },
  thinkingLevel: "off",
  actions: {
    canPrompt: true,
    canStop: false,
    canEnqueue: false,
    canManageSessions: true,
    canChangeSettings: true,
    canOpenPiTerminal: false,
  },
};

const noop = () => {};

test("SESSION-VIEW 会话控件显示标题、ID，并按空闲状态启用", () => {
  const html = renderToStaticMarkup(
    createElement(SessionPicker, {
      status: idle,
      onPick: noop,
      onRename: noop,
      onNew: noop,
    }),
  );
  expect(html).toContain('id="session"');
  expect(html).toContain('data-session-id="session-a"');
  expect(html).toContain("会话甲");
  expect(html).not.toContain("disabled");

  const busy = renderToStaticMarkup(
    createElement(SessionPicker, {
      status: {
        ...idle,
        phase: "running",
        actions: { ...idle.actions, canManageSessions: false },
      },
      onPick: noop,
      onRename: noop,
      onNew: noop,
    }),
  );
  expect(busy).toContain('id="new-session"');
  // 忙时三个会话操作都禁用。
  expect(busy.match(/disabled=""/g)).toHaveLength(3);
});

test("SETTINGS-VIEW 显示 Pi 插件管理且不再渲染模型设置", () => {
  const html = renderToStaticMarkup(
    createElement(SettingsView, {
      plugins: {
        workspaceAvailable: true,
        packages: [
          {
            source: "npm:@example/pi-tools",
            scope: "user",
            filtered: false,
            installedPath: "/agent/npm/pi-tools",
          },
          {
            source: "./project-plugin",
            scope: "project",
            filtered: true,
            installedPath: "/workspace/project-plugin",
          },
        ],
      },
      loading: false,
      onClose: noop,
      onRefresh: noop,
      onInstall: noop,
      onRemove: noop,
      onUpdate: noop,
    }),
  );
  expect(html).toContain('id="settings-back"');
  expect(html).toContain('id="plugin-source"');
  expect(html).toContain('id="plugin-scope"');
  expect(html).toContain('id="plugins-update"');
  expect(html).toContain("npm:@example/pi-tools");
  expect(html).toContain("用户");
  expect(html).toContain("当前项目");
  expect(html).toContain("已自定义加载范围");
  expect(html).not.toContain("settings-model-select");
  expect(html).not.toContain("settings-thinking-select");
  expect(html).toContain(
    'id="plugin-install" class="plugin-install-button" type="submit" disabled',
  );
  expect(html).toContain('id="plugins-update" class="quiet settings-command" type="button"');
  expect(html).toContain(
    'class="quiet plugin-remove" type="button" aria-label="移除插件 npm:@example/pi-tools"',
  );

  const loading = renderToStaticMarkup(
    createElement(SettingsView, {
      loading: true,
      onClose: noop,
      onRefresh: noop,
      onInstall: noop,
      onRemove: noop,
      onUpdate: noop,
    }),
  );
  expect(loading).toContain("正在读取插件…");
  expect(loading.match(/disabled=""/g)?.length).toBeGreaterThanOrEqual(4);

  const failed = renderToStaticMarkup(
    createElement(SettingsView, {
      plugins: { workspaceAvailable: false, packages: [] },
      error: "Pi 插件安装失败",
      loading: false,
      onClose: noop,
      onRefresh: noop,
      onInstall: noop,
      onRemove: noop,
      onUpdate: noop,
    }),
  );
  expect(failed).toContain("Pi 插件安装失败");
  expect(failed).toContain("还没有配置 Pi 插件");
  expect(failed).toContain('<option value="project" disabled="">当前项目</option>');
});
