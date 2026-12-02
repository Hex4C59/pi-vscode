// 欢迎页测试：空会话只显示图标和标题，历史入口留在顶栏。
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { ChatApp } from "../../src/webview/chatApp";

test("WELCOME-01 空会话不再显示历史与示例入口", () => {
  const html = renderToStaticMarkup(
    createElement(ChatApp, {
      api: {
        getState: () => ({ draft: "", referenceScope: "host", references: [] }),
        setState() {},
        postMessage() {},
      },
    }),
  );
  expect(html).toContain("你想在这个项目里做什么？");
  expect(html).toContain('id="empty"');
  expect(html).not.toContain("welcome-actions");
  expect(html).not.toContain("打开会话历史");
  expect(html).not.toContain("试写一个代码审阅任务");
  // 历史入口只剩顶栏的会话按钮。
  expect(html).toContain('id="session"');
  expect(html.match(/id="session"/g)).toHaveLength(1);
});
