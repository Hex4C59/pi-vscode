// 依赖门禁用例：真实仓库通过、反例被拦、契约只放类型、目标文档与源码一致。
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { expect, test } from "vitest";

const script = resolve("scripts/check-architecture.mjs");

/** 跑一次门禁，把退出码和两路输出一并带回，方便断言违规文案。 */
function checkArchitecture(root?: string) {
  const args = root ? [script, "--root", root] : [script];
  try {
    return { code: 0, output: execFileSync(process.execPath, args, { encoding: "utf8" }) };
  } catch (error) {
    const failure = error as { status?: number; stdout?: string; stderr?: string };
    return {
      code: failure.status ?? 1,
      output: `${failure.stdout ?? ""}${failure.stderr ?? ""}`,
    };
  }
}

/** 在临时目录里搭一份最小源码树，用来验证反例。 */
function project(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "pi-arch-"));
  for (const [path, text] of Object.entries(files)) {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
  return root;
}

function removeProject(root: string) {
  rmSync(root, { recursive: true, force: true });
}

/** 按缩进还原文档里的目录树，返回每个文件相对 src/ 的路径。 */
function documentedFiles(markdown: string) {
  const lines = markdown.split("\n");
  const start = lines.findIndex((line) => line.trim() === "src/");
  expect(start, "目标架构文档应有一段以 src/ 开头的目录树").toBeGreaterThanOrEqual(0);
  const stack: Array<{ indent: number; name: string }> = [];
  const files: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.trim() === "```") break;
    if (!line.trim()) continue;
    const indent = line.length - line.trimStart().length;
    const name = line.trim();
    while (stack.length && stack[stack.length - 1]!.indent >= indent) stack.pop();
    const path = [...stack.map((entry) => entry.name), name].join("/");
    if (name.endsWith("/")) stack.push({ indent, name: name.slice(0, -1) });
    else files.push(path);
  }
  return files;
}

function sourceFiles(directory: string, prefix = ""): string[] {
  return readdirSync(join(directory, prefix), { withFileTypes: true }).flatMap((entry) => {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    return entry.isDirectory() ? sourceFiles(directory, path) : [path];
  });
}

test("ARCH-01 真实仓库满足依赖表和契约约定", () => {
  const result = checkArchitecture();
  expect(result.output).not.toMatch(/越层|禁止的外部依赖|契约不得有运行时导出|循环依赖/);
  expect(result.code).toBe(0);
  expect(result.output).toContain("依赖检查通过");
});

test("ARCH-02 越层导入被拦下，合法的类型导入不报", () => {
  const root = project({
    "src/contracts/sidebar.ts": "export interface SidebarStatus { phase: string }\n",
    "src/host/vscode/view.ts": "export const view = 1;\n",
    "src/host/pi/agent.ts": "export const agent = 1;\n",
    "src/webview/panel.tsx":
      'import { view } from "../host/vscode/view";\nexport const panel = view;\n',
    "src/session/session.ts":
      'import { agent } from "../host/pi/agent";\nexport const session = agent;\n',
    "src/webview/contract.tsx":
      'import type { SidebarStatus } from "../contracts/sidebar";\nexport type Status = SidebarStatus;\n',
    "src/session/contract.ts":
      'import type { SidebarStatus } from "../contracts/sidebar";\nexport type Status = SidebarStatus;\n',
  });
  try {
    const result = checkArchitecture(root);
    expect(result.code).toBe(1);
    expect(result.output).toContain(
      "src/webview/panel.tsx → src/host/vscode/view.ts (越层运行时导入：webview 不能引用 host/vscode)",
    );
    expect(result.output).toContain(
      "src/session/session.ts → src/host/pi/agent.ts (越层运行时导入：session 不能引用 host/pi)",
    );
    expect(result.output).not.toContain("src/webview/contract.tsx");
    expect(result.output).not.toContain("src/session/contract.ts");
  } finally {
    removeProject(root);
  }
});

test("ARCH-03 契约里的运行时导出被拦下", () => {
  const root = project({
    "src/contracts/extra.ts": "export const n = 1;\nexport function f() {}\nexport class C {}\n",
    "src/webview/panel.tsx": "export const panel = 1;\n",
  });
  try {
    const result = checkArchitecture(root);
    expect(result.code).toBe(1);
    expect(result.output).toContain("src/contracts/extra.ts (契约不得有运行时导出");
    expect(result.output).toContain("n");
  } finally {
    removeProject(root);
  }
});

test("DOC-01 目标架构的目录树与 src 实际文件一致", () => {
  const markdown = readFileSync(resolve("docs/architecture/target.md"), "utf8");
  const documented = documentedFiles(markdown);
  for (const path of documented) {
    expect(existsSync(resolve("src", path)), `文档里的 ${path} 应存在`).toBe(true);
  }
  for (const path of sourceFiles(resolve("src"))) {
    expect(documented, `src/${path} 应写进目标架构`).toContain(path);
  }
  expect(markdown).not.toContain("resources/");
  expect(markdown).not.toContain("piResources");
  expect(markdown).not.toContain("resourcesView");
});
