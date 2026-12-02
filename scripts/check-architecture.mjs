// 依赖门禁：按模块规则检查 src 的跨层导入、外部依赖和循环引用。
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import ts from "typescript";

const sourceExtensions = [".ts", ".tsx"];

/**
 * 模块规则：`allow` 里是本模块可以引用的项目目录，`typeOnly` 记只允许类型导入的目录。
 * 外部包写法用前缀匹配，`node:` 表示所有 Node 内置模块。
 */
const rules = [
  {
    module: "extension.ts",
    allow: ["host", "session", "shared", "contracts"],
    typeOnly: ["contracts"],
  },
  {
    module: "session",
    allow: ["session", "shared", "contracts"],
    typeOnly: ["contracts"],
    forbid: ["host", "webview", "vscode", "@earendil-works/pi-coding-agent", "node:", "react"],
  },
  {
    module: "shared",
    allow: ["shared", "contracts"],
    typeOnly: ["contracts"],
    forbid: [
      "host",
      "session",
      "webview",
      "vscode",
      "@earendil-works/pi-coding-agent",
      "node:",
      "react",
    ],
  },
  { module: "contracts", allow: ["contracts"], typeOnly: ["contracts"], forbidExternal: true },
  {
    module: "host/pi",
    allow: ["host/pi", "session", "shared", "contracts"],
    typeOnly: ["contracts"],
    forbid: ["host/vscode", "webview"],
  },
  {
    module: "host/vscode",
    allow: ["host/vscode", "session", "shared", "contracts"],
    typeOnly: ["contracts"],
    forbid: ["host/pi", "webview"],
  },
  {
    module: "webview",
    allow: ["webview", "contracts", "shared"],
    typeOnly: ["contracts"],
    forbid: ["host", "session", "vscode", "node:"],
  },
];

function listSources(directory, prefix = "") {
  return readdirSync(join(directory, prefix), { withFileTypes: true }).flatMap((entry) => {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return listSources(directory, path);
    return sourceExtensions.some((extension) => path.endsWith(extension)) ? [path] : [];
  });
}

/** 按相对 src 的路径取模块名，`extension.ts` 单独成模块。 */
function moduleOf(path) {
  if (path === "extension.ts") return "extension.ts";
  const [first, second] = path.split("/");
  if (first === "host") return `${first}/${second}`;
  return first;
}

function ruleOf(path) {
  const module = moduleOf(path);
  const rule = rules.find((entry) => entry.module === module);
  if (!rule) throw new Error(`src/${path} 不属于任何模块，请先补进规则表。`);
  return rule;
}

/** `import type`、全为内联 type 的命名导入和 `export type from` 都算类型导入。 */
function isTypeOnlyImport(statement) {
  const clause = statement.importClause;
  if (!clause) return false;
  if (clause.isTypeOnly) return true;
  if (clause.name) return false;
  const bindings = clause.namedBindings;
  if (!bindings || !ts.isNamedImports(bindings)) return false;
  return bindings.elements.length > 0 && bindings.elements.every((element) => element.isTypeOnly);
}

/** 收集一个文件的导入：项目内相对路径、外部包，以及每种导入是否只涉及类型。 */
function importsOf(path, text, violations) {
  const sourceFile = ts.createSourceFile(
    path,
    text,
    ts.ScriptTarget.ESNext,
    true,
    path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const imports = [];
  for (const statement of sourceFile.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      imports.push({
        specifier: statement.moduleSpecifier.text,
        typeOnly: isTypeOnlyImport(statement),
      });
      continue;
    }
    if (ts.isExportDeclaration(statement) && statement.moduleSpecifier) {
      imports.push({
        specifier: statement.moduleSpecifier.text,
        typeOnly: statement.isTypeOnly,
      });
      continue;
    }
    // 契约只放可序列化数据，运行时导出会让页面在 import 时真的执行代码。
    if (moduleOf(path) === "contracts") {
      const exported =
        ts.isVariableStatement(statement) &&
        statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
          ? statement.declarationList.declarations
              .map((declaration) => declaration.name.getText(sourceFile))
              .join("、")
          : statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) &&
              (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement))
            ? (statement.name?.getText(sourceFile) ?? "默认导出")
            : undefined;
      if (exported) violations.push(`src/${path} (契约不得有运行时导出：${exported})`);
    }
  }
  return imports;
}

/** 把相对 specifier 解析成 src 内的路径，解析不到时返回 undefined。 */
function resolveLocal(specifier, from) {
  if (!specifier.startsWith(".")) return undefined;
  const base = resolve(from, "..", specifier);
  const candidates = [
    base,
    ...sourceExtensions.map((extension) => `${base}${extension}`),
    ...sourceExtensions.map((extension) => join(base, `index${extension}`)),
  ];
  return candidates.find((candidate) => {
    try {
      readFileSync(candidate);
      return true;
    } catch {
      return false;
    }
  });
}

function toPath(root, absolute) {
  return relative(join(root, "src"), absolute).split(sep).join("/");
}

/** 允许列表既可以写具体模块（`host/pi`），也可以写它所在的目录（`host`）。 */
function allows(rule, module) {
  return rule.allow.some((entry) => module === entry || module.startsWith(`${entry}/`));
}

function matchesPackage(specifier, prefix) {
  if (prefix === "node:") return specifier.startsWith("node:") || isNodeBuiltin(specifier);
  return (
    specifier === prefix || specifier.startsWith(`${prefix}/`) || specifier.startsWith(`${prefix}-`)
  );
}

const nodeBuiltins = new Set([
  "assert",
  "buffer",
  "child_process",
  "crypto",
  "events",
  "fs",
  "http",
  "https",
  "module",
  "net",
  "os",
  "path",
  "process",
  "stream",
  "string_decoder",
  "timers",
  "tty",
  "url",
  "util",
  "zlib",
]);

function isNodeBuiltin(specifier) {
  return nodeBuiltins.has(specifier.split("/")[0]) || nodeBuiltins.has(specifier);
}

/** 找出项目内导入图中的回路，每条回路只报一次。 */
function findCycles(graph) {
  const cycles = [];
  const state = new Map();
  const stack = [];
  const visit = (path) => {
    state.set(path, "open");
    stack.push(path);
    for (const next of graph.get(path) ?? []) {
      if (state.get(next) === "open") {
        const start = stack.indexOf(next);
        const cycle = [...stack.slice(start), next];
        const key = [...cycle].sort().join("|");
        if (!cycles.some((entry) => [...entry].sort().join("|") === key)) cycles.push(cycle);
        continue;
      }
      if (!state.has(next)) visit(next);
    }
    stack.pop();
    state.set(path, "closed");
  };
  for (const path of graph.keys()) if (!state.has(path)) visit(path);
  return cycles;
}

function main() {
  const { values } = parseArgs({ options: { root: { type: "string", default: "." } } });
  const root = resolve(values.root);
  const sourceRoot = join(root, "src");
  const files = listSources(sourceRoot);
  const violations = [];
  const graph = new Map();
  let importCount = 0;

  for (const path of files) {
    const absolute = join(sourceRoot, path);
    const rule = ruleOf(path);
    const imports = importsOf(path, readFileSync(absolute, "utf8"), violations);
    const edges = [];
    for (const { specifier, typeOnly } of imports) {
      importCount++;
      const local = resolveLocal(specifier, absolute);
      if (local) {
        const target = toPath(root, local);
        edges.push(target);
        const targetRule = ruleOf(target);
        const kind = typeOnly ? "类型导入" : "运行时导入";
        if (!allows(rule, targetRule.module)) {
          violations.push(
            `src/${path} → src/${target} (越层${kind}：${rule.module} 不能引用 ${targetRule.module})`,
          );
          continue;
        }
        if (typeOnly) continue;
        if (rule.typeOnly?.some((allowed) => targetRule.module === allowed)) {
          violations.push(
            `src/${path} → src/${target} (越层运行时导入：${targetRule.module} 只能 import type)`,
          );
        }
        continue;
      }
      if (specifier.startsWith(".")) {
        // 相对路径必须落在 src 内，写错的路径不能被当成外部包放过。
        violations.push(`src/${path} → ${specifier} (无法解析的项目内导入)`);
        continue;
      }
      if (rule.forbidExternal) {
        violations.push(`src/${path} (契约不得导入外部包：${specifier})`);
        continue;
      }
      const forbidden = rule.forbid?.find((prefix) => matchesPackage(specifier, prefix));
      if (forbidden)
        violations.push(
          `src/${path} → ${specifier} (禁止的外部依赖：${rule.module} 不能用 ${forbidden})`,
        );
    }
    graph.set(path, edges);
  }

  for (const cycle of findCycles(graph)) {
    violations.push(`循环依赖：${cycle.map((path) => `src/${path}`).join(" → ")}`);
  }

  for (const message of violations) console.log(message);
  if (violations.length) {
    process.exitCode = 1;
    return;
  }
  console.log(`依赖检查通过：${files.length} 个文件，${importCount} 条模块导入`);
}

main();
