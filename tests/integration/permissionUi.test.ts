// 权限界面测试：检查默认选择器和通用工具确认卡的可见内容。
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { SidebarDialog } from "../../src/contracts/sidebar";
import { ChatApp } from "../../src/webview/chatApp";
import { DialogView } from "../../src/webview/dialogView";

const noop = () => {};

test("PERMISSION-VIEW 输入区显示三种权限和未生效状态", () => {
  const html = renderToStaticMarkup(
    createElement(ChatApp, {
      api: { getState: () => undefined, setState: noop, postMessage: noop },
    }),
  );
  expect(html).toContain('id="permission-mode"');
  expect(html).toContain("只读工具");
  expect(html).toContain("改动前确认");
  expect(html).toContain("自动执行");
  expect(html).toContain('aria-haspopup="menu"');
  expect(html.match(/role="menuitemradio"/g)).toHaveLength(3);
  expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
  expect(html).toContain('aria-label="工具权限，改动前确认"');
  expect(html).toContain('id="permission-applied"');
  expect(html).toContain("未生效");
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
