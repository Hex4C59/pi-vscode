// 执行记录测试：核对长工具序列在收起和展开时呈现的实际信息。
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { SidebarEntry } from "../../src/contracts/sidebar";
import { TranscriptView } from "../../src/webview/transcript/transcriptView";

function tool(
  id: number,
  name: string,
  args: unknown,
  status: "done" | "error" | "running" | "stopped" = "done",
): SidebarEntry {
  return {
    kind: "tool",
    id,
    name,
    input: JSON.stringify(args),
    output: "<script>plain output</script>",
    status,
  };
}
function render(entries: SidebarEntry[]) {
  return renderToStaticMarkup(createElement(TranscriptView, { entries, onOpenFile: () => {} }));
}

test("长会话首屏展示最近记录，提供更早记录入口", () => {
  const html = render(
    Array.from({ length: 480 }, (_, id) => ({ id, kind: "user", text: `消息-${id}` })),
  );
  expect(html).toContain("加载更早的记录");
  expect(html).not.toContain(">消息-0<");
  expect(html).toContain(">消息-479<");
});

test("EXEC-01 连续操作默认收起，失败数、命令和文件可查", () => {
  const html = render([
    tool(1, "bash", { command: "npm test" }),
    tool(2, "edit", { path: "src/extension.ts" }, "error"),
  ]);
  expect(html).toMatch(/<details class="execution-group"[^>]*>/);
  expect(html).not.toMatch(/<details class="execution-group"[^>]* open/);
  expect(html).toContain("2 步");
  expect(html).toContain("1 步失败");
  expect(html).toContain(">运行命令 · npm test<");
  expect(html).toContain(">修改文件 · src/extension.ts<");
  expect(html).toContain("&lt;script&gt;plain output&lt;/script&gt;");
});
test("EXEC-02 运行摘要标明当前命令，用户通知分隔工具组", () => {
  const html = render([
    tool(1, "bash", { command: "ls" }),
    tool(2, "bash", { command: "npm run check" }, "running"),
    { kind: "notice", id: 3, text: "等待审批" },
    tool(4, "custom_tool", {}),
  ]);
  expect(html).toMatch(/class="live-target"[^]*?运行命令 · npm run check<\/span>/);
  expect(html).toContain('<span class="step-action">运行命令 · npm run check</span>');
  expect(html).toContain("等待审批");
  expect(html).toContain("custom_tool");
  expect(html.match(/class="execution-heading"/g)).toHaveLength(1);
});
