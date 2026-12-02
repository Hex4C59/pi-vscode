// 权限界面测试：检查默认选择器和通用工具确认卡的可见内容。
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { SidebarDialog } from "../../src/contracts/sidebar";
import { ChatApp } from "../../src/webview/chatApp";
import { DialogView } from "../../src/webview/dialogView";
import { sandboxTitle } from "../fixtures/sandboxApproval";

const noop = () => {};

function selectMarkup(title: string, options = ["Allow once", "Deny"]) {
  return renderToStaticMarkup(
    createElement(DialogView, {
      dialog: { method: "select", id: "select-1", title, options },
      onAnswer: noop,
      onOpenWritePreview: noop,
    }),
  );
}

test("沙盒审批只加粗风险标题，命令和原因可见，模板说明默认收起", () => {
  const html = selectMarkup(sandboxTitle("pwd\nScope: literal"));
  expect(html).toContain('id="dialog-title">Bash outside sandbox</strong>');
  expect(html).toContain(">/project<");
  expect(html).toContain("<code>pwd\nScope: literal</code>");
  expect(html).toContain(">Inspect the build output.</p>");
  expect(html).toMatch(
    /<details><summary>[^<]+<\/summary>[^]*Command timeout: 30s\.[^]*Later commands require new approval\.<\/p><\/details>/,
  );
});

test("格式变化时完整显示审批原文，普通插件选择仍沿用通用对话框", () => {
  const html = selectMarkup("Bash outside sandbox\nCommand: partial\nUnknown: more data");
  expect(html).toContain("Command: partial\nUnknown: more data</p>");
  expect(html).not.toContain("<details>");
  expect(selectMarkup("Other picker", ["one", "two"])).toContain('id="dialog-fields"');
});

test("命令中的不可见补充平面字符按完整码点显示", () => {
  expect(selectMarkup(sandboxTitle("pwd\u{e0001}"))).toContain("<code>pwd\\u{e0001}</code>");
});

test("PERMISSION-VIEW 未发现插件命令时隐藏权限入口", () => {
  const html = renderToStaticMarkup(
    createElement(ChatApp, {
      api: { getState: () => undefined, setState: noop, postMessage: noop },
    }),
  );
  expect(html).not.toContain('id="permission-mode"');
});

test("写入审批以目标路径打开 Diff，并提供单次批准", () => {
  const html = renderToStaticMarkup(
    createElement(DialogView, {
      dialog: {
        id: "write-a",
        method: "write_approval",
        title: "写入审批",
        tool: "write",
        path: "src/title.ts",
        refreshed: true,
      },
      onAnswer: noop,
      onOpenWritePreview: noop,
    }),
  );
  expect(html).toMatch(
    /<button[^>]*id="write-preview"[^>]*>[^]*?src\/title\.ts[^]*?查看 Diff[^]*?<\/button>/,
  );
  expect(html).toContain("允许这次");
  expect(html).toContain("文件已变化，请重新审阅。");
});

test("PERMISSION-DIALOG 工具审批展示名称、参数以及允许和拒绝", () => {
  const html = renderToStaticMarkup(
    createElement(DialogView, {
      dialog: {
        id: "approval-a",
        title: "工具执行审批",
        method: "tool_approval",
        callId: "call-a",
        tool: "bash",
        input: 'printf "hello" > result.txt',
      } as unknown as SidebarDialog,
      onAnswer: noop,
      onOpenWritePreview: noop,
    }),
  );
  expect(html).toContain('data-approval-id="approval-a"');
  expect(html).toContain("bash");
  expect(html).toContain("result.txt");
  expect(html).toContain('id="tool-allow"');
  expect(html).toContain('id="tool-deny"');
  expect(html).not.toContain('id="write-preview"');
});
