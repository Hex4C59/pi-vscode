// 组件测试：用 react-dom/server 核对会话控件与设置页的稳定定位和禁用规则。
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

test("SETTINGS-VIEW 显示 Pi 确认值和候选，加载时禁用下拉框", () => {
  const html = renderToStaticMarkup(
    createElement(SettingsView, {
      status: idle,
      candidates: {
        sessionId: "session-a",
        model: { provider: "fixture", id: "plain" },
        models: [
          { provider: "fixture", id: "plain" },
          { provider: "fixture", id: "reasoning" },
        ],
        thinkingLevels: ["off", "low"],
      },
      loading: false,
      onClose: noop,
      onModel: noop,
      onThinkingLevel: noop,
    }),
  );
  expect(html).toContain('id="settings-back"');
  expect(html).toContain('data-provider="fixture"');
  expect(html).toContain('data-model-id="plain"');
  // option 值是 JSON，显示文本才是 provider/id；页面据此按模型标识配对。
  expect(html).toContain(
    'value="{&quot;provider&quot;:&quot;fixture&quot;,&quot;id&quot;:&quot;reasoning&quot;}"',
  );
  expect(html).toContain(">fixture/reasoning</option>");
  expect(html).toContain('value="low"');
  expect(html).not.toContain("disabled");

  const loading = renderToStaticMarkup(
    createElement(SettingsView, {
      status: idle,
      loading: true,
      onClose: noop,
      onModel: noop,
      onThinkingLevel: noop,
    }),
  );
  expect(loading).toContain("正在读取设置…");
  expect(loading.match(/disabled=""/g)).toHaveLength(2);

  const failed = renderToStaticMarkup(
    createElement(SettingsView, {
      status: idle,
      error: "Pi 拒绝了变更",
      loading: false,
      onClose: noop,
      onModel: noop,
      onThinkingLevel: noop,
    }),
  );
  expect(failed).toContain("Pi 拒绝了变更");
});
