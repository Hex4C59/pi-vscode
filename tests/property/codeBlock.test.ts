// 代码片段属性：着色后仍逐字显示原文，预览只按行截取。
import fc from "fast-check";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { CodeBlock } from "../../src/webview/transcript/codeBlock";

const line = fc
  .array(fc.constantFrom(" ", "\t", "中文🙂", "<tag>", "&amp;", "'", '"', "return 1", "#"), {
    maxLength: 8,
  })
  .map((parts) => parts.join(""));

test("CODE-P01 高亮和纯文本预览都保留缩进、空行、字面标签和实体", () => {
  fc.assert(
    fc.property(
      fc.array(line, { minLength: 1, maxLength: 32 }),
      fc.constantFrom("py", "js", "fixture-format", ""),
      (lines, language) => {
        const text = lines.join("\n");
        const html = renderToStaticMarkup(createElement(CodeBlock, { text, language }));
        const rendered = html.match(/<code>[\s\S]*?<\/code>/)![0];
        const visible = lines.slice(0, 16).join("\n");
        expect(rendered.replace(/<span class="[\w .-]+">|<\/span>/g, "")).toBe(
          renderToStaticMarkup(createElement("code", null, visible)),
        );
        expect(html.includes('aria-expanded="false"')).toBe(lines.length > 16);
        if (language === "fixture-format" || !language) expect(rendered).not.toContain("<span");
      },
    ),
    { numRuns: 300 },
  );
});

test("CODE-01 超长单行以原文显示并保留复制入口", () => {
  const text = "return '&' ".repeat(7000);
  const html = renderToStaticMarkup(createElement(CodeBlock, { text, language: "python" }));
  expect(html).toContain(renderToStaticMarkup(createElement("code", null, text)));
  expect(html).toContain('aria-label="复制完整代码"');
});
