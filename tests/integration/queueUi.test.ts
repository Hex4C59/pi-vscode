// 队列界面测试：核对草稿回填的追加语义，以及输入区的队列列表和模式切换。
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Composer } from "../../src/webview/composer";
import { createSidebarState, sidebarReducer } from "../../src/webview/sidebarState";

const noop = () => {};

const composerProps = {
  draft: "",
  canSend: true,
  canStop: false,
  canEnqueue: false,
  queueMode: "steer" as const,
  isPastingImage: false,
  references: [],
  imagePreviews: {},
  commandPrefilled: false,
  onDraftChange: noop,
  onPasteImages: noop,
  onFileQuery: noop,
  onCommandQuery: noop,
  onCloseCandidates: noop,
  onChooseFile: noop,
  onChooseCommand: noop,
  onOpenReference: noop,
  onRemoveReference: noop,
  onQueueMode: noop,
  onSubmit: noop,
  onStop: noop,
};

test("QUEUE-05 回填草稿追加在原文之后并保留引用", () => {
  const reference = { kind: "file" as const, id: "file-1", path: "src/a.ts" };
  const state = {
    ...createSidebarState("原来的草稿", "scope-1", [reference]),
    promptError: "旧错误",
  };
  const appended = sidebarReducer(state, { type: "draft_append", text: "改成只读\n\n再补测试" });
  expect(appended.draft).toBe("原来的草稿\n\n改成只读\n\n再补测试");
  expect(appended.references).toEqual([reference]);
  expect(appended.draftVersion).toBe(state.draftVersion + 1);
  expect(appended.promptError).toBeUndefined();

  const empty = sidebarReducer(createSidebarState(), { type: "draft_append", text: "只有回填" });
  expect(empty.draft).toBe("只有回填");
});

test("QUEUE-06 运行中显示队列列表和插话、追加切换", () => {
  const queue = { steering: ["先看这里"], followUp: ["完成后再总结"] };
  const running = renderToStaticMarkup(
    createElement(Composer, {
      ...composerProps,
      canSend: true,
      canStop: true,
      canEnqueue: true,
      queueMode: "follow_up",
      queue,
    }),
  );
  expect(running).toContain('id="queue-mode"');
  expect(running).toContain('id="mode-steer"');
  expect(running).toContain('id="mode-follow-up"');
  expect(running).toContain('aria-pressed="false"');
  expect(running).toContain('aria-pressed="true"');
  expect(running).toContain('id="queue"');
  expect(running).toContain('data-kind="steering"');
  expect(running).toContain('data-kind="follow_up"');
  expect(running).toContain("先看这里");
  expect(running).toContain("完成后再总结");
  expect(running).toMatch(/id="send"[^>]*aria-label="追加"/);

  const idle = renderToStaticMarkup(createElement(Composer, composerProps));
  expect(idle).not.toContain('id="queue-mode"');
  expect(idle).not.toContain('id="queue"');
  expect(idle).toMatch(/id="send"[^>]*aria-label="发送"/);
});
