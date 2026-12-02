// 助手轮次属性：同一用户指令的中间消息、工具和末条回复共用一次结算。
import fc from "fast-check";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import type { SidebarEntry } from "../../src/contracts/sidebar";
import { RunActivity } from "../../src/webview/transcript/runActivity";
import { TranscriptView } from "../../src/webview/transcript/transcriptView";

vi.mock("../../src/webview/transcript/responseMarkdown", () => ({
  ResponseMarkdown: ({ text }: { text: string }) => text,
  fileFragment: "#pi-file",
}));

test("TURN-P01 流式阶段只显示工具数量，结算后按用户边界累加用量", () => {
  fc.assert(
    fc.property(
      fc.array(fc.integer({ min: 1, max: 90 }), { minLength: 2, maxLength: 5 }),
      (usage) => {
        const entries: SidebarEntry[] = [
          { id: 1, kind: "user", text: "prior" },
          { id: 2, kind: "assistant", text: "previous", totalTokens: 200 },
          { id: 3, kind: "user", text: "current" },
        ];
        for (const totalTokens of usage) {
          entries.push({
            id: entries.length + 1,
            kind: "assistant",
            text: "transition",
            totalTokens,
          });
          entries.push({
            id: entries.length + 1,
            kind: "tool",
            name: "bash",
            input: '{"command":"pwd"}',
            output: "",
            status: "done",
          });
        }
        const render = (settled: boolean) =>
          renderToStaticMarkup(
            createElement(TranscriptView, { entries, settled, onOpenFile: () => {} }),
          );
        expect(render(false).match(/class="reply-footer"/g)).toHaveLength(1);
        const html = render(true);
        expect(html.match(/class="reply-footer"/g)).toHaveLength(2);
        expect(html.lastIndexOf("reply-footer")).toBeGreaterThan(html.lastIndexOf("step-detail"));
        expect(html).toContain(usage.reduce((a, b) => a + b, 0) + " tokens");
      },
    ),
    { numRuns: 35 },
  );
});

test("TURN-02 底栏只显示运行数量", () => {
  const html = renderToStaticMarkup(
    createElement(RunActivity, {
      entries: [
        {
          id: 1,
          kind: "tool",
          name: "bash",
          input: '{"command":"pwd"}',
          output: "",
          status: "running",
        },
      ],
    }),
  );
  expect(html).toContain("1");
  expect(html).not.toMatch(/pwd|activity-spinner/);
});
