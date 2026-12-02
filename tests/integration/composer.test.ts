// 输入区测试：核对键盘提交、诊断按钮和从草稿恢复的预览。
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { SidebarReference } from "../../src/contracts/sidebar";
import { ChatApp } from "../../src/webview/chatApp";
import { shouldSubmit } from "../../src/webview/composer";

test("COMPOSER-P01 Enter 提交，Shift+Enter 和输入法组词不提交", () => {
  const base = { key: "Enter", shiftKey: false, isComposing: false, keyCode: 13 };
  expect(shouldSubmit(base)).toBe(true);
  expect(shouldSubmit({ ...base, shiftKey: true })).toBe(false);
  expect(shouldSubmit({ ...base, isComposing: true })).toBe(false);
  // 输入法在某些浏览器里仍报 keyCode 229，必须一起拦住。
  expect(shouldSubmit({ ...base, keyCode: 229 })).toBe(false);
  expect(shouldSubmit({ ...base, key: "a" })).toBe(false);
});

test("V2 侧栏从顶栏更多菜单进入设置、改名和运行详情", () => {
  const html = renderDraft([]);
  const menu = html.match(/id="session-menu"[\s\S]*?<\/nav>/)?.[0] ?? "";
  for (const id of ["rename-session", "settings-open", "runtime-open"])
    expect(menu).toContain(`id="${id}"`);
  expect(html).toContain("你想在这个项目里做什么？");
});

function renderDraft(references: SidebarReference[]) {
  return renderToStaticMarkup(
    createElement(ChatApp, {
      api: {
        getState: () => ({ draft: "请解释这段代码", referenceScope: "host", references }),
        setState() {},
        postMessage() {},
      },
    }),
  );
}

test("COMPOSER-VIEW 输入区左侧依次为添加和权限，右侧为模型和发送", () => {
  const html = renderDraft([]);
  const form = html.match(/<form[^>]*id="composer"[\s\S]*?<\/form>/)?.[0] ?? "";
  for (const id of [
    "context-toggle",
    "context-options",
    "attach",
    "attach-diagnostic",
    "attach-image",
    "command",
    "model-effort-trigger",
    "model-popover",
    "model-provider",
    "model-list",
    "thinking-level",
    "send",
  ])
    expect(form).toContain(`id="${id}"`);
  const [tools, execute] = form.split('class="composer-execute"');
  expect(tools).toContain('id="context-toggle"');
  expect(execute).toMatch(/id="model-effort-trigger"[\s\S]*?id="send"/);
  expect(form).not.toContain("选择 Pi Agent 扩展命令");
  expect(html).not.toContain('id="chat-secondary-toolbar"');
  expect(form).toMatch(/id="context-options"[^>]*popover="auto"/);
});

test("IMAGE-VIEW 图片引用显示为带文件名和移除按钮的预览卡片", () => {
  const html = renderDraft([{ kind: "image", id: "image", name: "截图.png" }]);
  expect(html).toContain('data-kind="image"');
  expect(html).toContain("image-reference");
  expect(html).toContain("image-reference-placeholder");
  expect(html).toContain("截图.png");
  expect(html).toContain('aria-label="移除引用 截图.png"');
});

test.each([
  ["Error", "错误"],
  ["Warning", "警告"],
  ["Information", "信息"],
  ["Hint", "提示"],
] as const)("DIAGNOSTIC-VIEW 恢复 %s 诊断后可按中文标签展开并检查完整原文", (severity, label) => {
  const html = renderDraft([
    {
      kind: "diagnostic",
      id: "first",
      severity,
      path: "src/a.ts",
      startLine: 2,
      endLine: 3,
      message: "请检查 <strong>此表达式</strong>\n第二行",
      codeText: "  const x = <Widget />;\n  use(x);",
    },
  ]);
  const preview = html.match(/<details\b[^>]*>([\s\S]*?)<\/details>/)?.[1];
  expect(preview).toBeDefined();
  const summary = preview?.match(/<summary\b[^>]*>([\s\S]*?)<\/summary>/)?.[1];
  expect(summary).toContain("src/a.ts:2-3");
  expect(summary).toContain(label);
  expect(preview).toContain("请检查 &lt;strong&gt;此表达式&lt;/strong&gt;\n第二行");
  expect(preview).toContain("  const x = &lt;Widget /&gt;;\n  use(x);");
  expect(html).toContain("请解释这段代码");
});
