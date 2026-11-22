// 验证入口：运行桌面用例并记录本次执行的版本、结果与证据。
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";

function git(args) {
  return spawnSync("git", args, { encoding: "utf8" });
}

function revision() {
  const head = git(["rev-parse", "--verify", "HEAD"]);
  const files = git(["status", "--porcelain", "--untracked-files=normal"]);
  return {
    sha: head.status === 0 ? head.stdout.trim() : null,
    dirty: files.status === 0 ? Boolean(files.stdout.trim()) : null,
  };
}

function run(args, env = process.env) {
  return new Promise((done, reject) => {
    const child = spawn(process.execPath, args, { stdio: "inherit", env });
    child.once("error", reject);
    child.once("close", (code, signal) => done(code ?? (signal ? 1 : 0)));
  });
}

async function sha256(file) {
  const hash = createHash("sha256");
  for await (const bytes of createReadStream(file)) hash.update(bytes);
  return hash.digest("hex");
}

async function json(file) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return undefined;
    throw error;
  }
}

const args = process.argv.slice(2);
const recordNone = args.length === 1 && args[0] === "--record-none";
const filtered = args.length === 2 && args[0] === "-t" && Boolean(args[1]);
if (args.length && !recordNone && !filtered) {
  throw new Error("用法：npm run test:e2e -- [-t '<用例名称正则>' | --record-none]");
}

const start = new Date();
const before = revision();
const root = resolve("test-results/e2e");
await mkdir(root, { recursive: true });
const directory = await mkdtemp(join(root, `${start.toISOString().replaceAll(":", "-")}-`));
const output = join(directory, "vitest.json");
const vsix = process.env.PI_E2E_VSIX;
const editor = process.env.PI_E2E_EDITOR ?? null;
const cli = process.env.PI_E2E_CLI ?? "code";
const report = {
  startedAt: start.toISOString(),
  source: before,
  environment: {
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    editor,
    cli,
    editorVersion: null,
    mode: vsix ? "vsix" : "development",
    injectedFailure: process.env.PI_E2E_INJECT_FAILURE === "1",
  },
  artifact: null,
  filter: args[1] ?? null,
  result: recordNone ? "none" : "failed",
  cases: [],
};

try {
  if (!recordNone) {
    if (!editor) throw new Error("请将 PI_E2E_EDITOR 设为桌面编辑器可执行文件的绝对路径");
    const version = spawnSync(cli, ["--version"], { encoding: "utf8", timeout: 5_000 });
    if (version.status === 0)
      report.environment.editorVersion = version.stdout.trim().split(/\r?\n/)[0] || null;
    if (vsix)
      report.artifact = { path: resolve(vsix), sha256: await sha256(vsix), sourceSha: null };
    const types = await run(["node_modules/typescript/bin/tsc", "-p", "tsconfig.test.json"]);
    const compile = types || (vsix ? 0 : await run(["scripts/esbuild.mjs"]));
    if (compile !== 0) throw new Error("E2E 构建或类型检查失败");
    const result = await run(
      [
        "node_modules/vitest/vitest.mjs",
        "run",
        "--project",
        "e2e",
        "--reporter=default",
        "--reporter=json",
        `--outputFile.json=${output}`,
        ...(filtered ? [`--testNamePattern=${args[1]}`] : []),
      ],
      {
        ...process.env,
        PI_E2E_REPORT_DIR: directory,
      },
    );
    const data = await json(output);
    const assertions = data?.testResults.flatMap((file) => file.assertionResults) ?? [];
    report.cases = await Promise.all(
      assertions.map(async ({ title, status, duration = null, failureMessages }) => {
        const id = title.split(" ")[0];
        const detailsPath = join(directory, id, "steps.json");
        const details = await json(detailsPath);
        return {
          id,
          title,
          durationMs: duration,
          result: status === "pending" || status === "skipped" ? "none" : status,
          failedStep: details?.failedStep ?? null,
          steps: details?.steps ?? [],
          artifacts: details
            ? [`${id}/steps.json`, ...details.artifacts.map((file) => `${id}/${file}`)]
            : [],
          failures: failureMessages,
        };
      }),
    );
    if (result === 0 && report.cases.some((test) => test.result === "passed"))
      report.result = "passed";
    else process.exitCode = result || 1;
  }
} catch (error) {
  report.error = String(error);
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  report.sourceAtEnd = revision();
  report.files = await readdir(directory, { recursive: true });
  const file = join(directory, "verification.json");
  await writeFile(file, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`验证报告 ${relative(process.cwd(), file)}`);
  if (report.error) console.error(report.error);
}
