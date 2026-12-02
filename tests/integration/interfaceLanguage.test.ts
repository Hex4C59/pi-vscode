// 语言设置测试：验证首次打开设置页时可选择中英文。
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { SettingsView } from "../../src/webview/settingsView";

test("LANGUAGE-01 设置页默认选中简体中文并提供 English", () => {
  const noop = () => {};
  const html = renderToStaticMarkup(
    createElement(SettingsView, {
      loading: false,
      onClose: noop,
      onRefresh: noop,
      onInstall: noop,
      onRemove: noop,
      onUpdate: noop,
    }),
  );
  expect(html).toContain('id="interface-language"');
  expect(html).toMatch(/<option value="zh-CN" selected="">简体中文<\/option>/);
  expect(html).toContain('<option value="en">English</option>');
});
