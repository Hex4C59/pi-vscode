// 文档链接检查：仓库里的 Markdown 链接必须指向存在的文件和标题锚点。
import { readdirSync } from "node:fs";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { expect, test } from "vitest";

// 这些目录不是仓库文档：依赖、版本库内部、报告与第三方原样副本。
const skipped = new Set(["node_modules", ".git", "test-results", "out", ".vscode-test"]);

/** 列出仓库里会随交付保留的 Markdown。 */
function markdownFiles(directory: string, prefix = ""): string[] {
  return readdirSync(join(directory, prefix), { withFileTypes: true }).flatMap((entry) => {
    if (skipped.has(entry.name)) return [];
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return markdownFiles(directory, path);
    return entry.name.endsWith(".md") ? [path] : [];
  });
}

/** 与 GitHub 的标题锚点规则保持一致，够用即可。 */
function slug(heading: string) {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^\w\u4e00-\u9fa5 -]/g, "")
    .replace(/ /g, "-");
}

function headings(file: string) {
  return [...readFileSync(file, "utf8").matchAll(/^#{1,6} (.+)$/gm)].map((match) =>
    slug(match[1]!),
  );
}

/** 围栏代码块里的链接是示例，不参与检查。 */
function links(file: string) {
  const found: Array<{ line: number; link: string }> = [];
  let fenced = false;
  readFileSync(file, "utf8")
    .split("\n")
    .forEach((text, index) => {
      if (/^\s*```/.test(text)) {
        fenced = !fenced;
        return;
      }
      if (fenced) return;
      for (const match of text.matchAll(/\]\(([^)\s]+)\)/g))
        found.push({ line: index + 1, link: match[1]! });
    });
  return found;
}

test("DOC-02 Markdown 链接的文件和锚点都存在", () => {
  const broken: string[] = [];
  for (const file of markdownFiles(".")) {
    for (const { line, link } of links(file)) {
      if (/^https?:|^mailto:/.test(link)) continue;
      const [relative, anchor] = link.split("#");
      const target = relative ? resolve(dirname(file), relative) : file;
      if (!existsSync(target)) {
        broken.push(`${file}:${line} 缺少文件 ${link}`);
        continue;
      }
      // #L21 是源码行锚点，由 GitHub 解释，不是标题锚点。
      if (!anchor || /^L\d+$/.test(anchor)) continue;
      if (!headings(target).includes(anchor.toLowerCase()))
        broken.push(`${file}:${line} 缺少锚点 ${link}`);
    }
  }
  expect(broken).toEqual([]);
});
