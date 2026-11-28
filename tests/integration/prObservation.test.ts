// PR 观察模式测试：读取 Actions 入口，执行摘要步骤并核对不同运行结果。
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";

const scripts = { types: "check", lint: "lint", format: "format:check", tests: "test" };
const jobs = Object.keys(scripts);
const workflowDir = ".github/workflows";
function workflow(name: string) {
  const path = `${workflowDir}/${name}.yml`;
  expect(existsSync(path), `GitHub Actions 应提供 ${path}`).toBe(true);
  return parse(readFileSync(path, "utf8"));
}

test("CI-01 PR 更新独立运行四项检查，检出明确的候选提交", () => {
  const observer = workflow("pr-observe");
  expect(Object.keys(observer.on)).toEqual(["pull_request"]);
  expect(observer.on.pull_request.types).toEqual(
    expect.arrayContaining(["opened", "reopened", "synchronize"]),
  );
  expect(observer.permissions).toEqual({ contents: "read" });
  for (const [id, script] of Object.entries(scripts)) {
    expect(observer.jobs[id]).toMatchObject({
      uses: "./.github/workflows/npm-check.yml",
      with: { script },
    });
    expect(observer.jobs[id].needs).toBeUndefined();
  }
  expect(observer.jobs.report.needs.sort()).toEqual([...jobs].sort());
  expect(observer.jobs.report.if).toBe("always()");
  const steps = workflow("npm-check").jobs.check.steps;
  expect(
    steps.find((s: { uses?: string }) => s.uses?.startsWith("actions/checkout@"))?.with,
  ).toMatchObject({
    ref: "${{ github.event.pull_request.head.sha }}",
    "persist-credentials": false,
  });
  expect(steps.map((s: { run?: string }) => s.run).filter(Boolean)).toEqual([
    "npm ci",
    'npm run "$NPM_SCRIPT"',
  ]);
});

test.each([
  [["success", "success", "success", "success"], "全部通过"],
  [["success", "failure", "success", "success"], "存在失败"],
  [["cancelled", "skipped", "success"], "证据不完整"],
] as const)("CI-02 汇总作业的平台结论 %j", (results, verdict) => {
  const [step] = workflow("pr-observe").jobs.report.steps;
  expect(step.shell).toBe("node {0}");
  expect(step.env.NEEDS_JSON).toBe("${{ toJSON(needs) }}");
  const dir = mkdtempSync(join(tmpdir(), "pi-ci-"));
  try {
    const file = join(dir, "summary.md");
    const needs = Object.fromEntries(results.map((result, i) => [jobs[i], { result }]));
    const url = "https://github.com/example/repo/actions/runs/12/attempts/2";
    execFileSync(process.execPath, ["-e", step.run], {
      env: {
        ...process.env,
        NEEDS_JSON: JSON.stringify(needs),
        BASE_SHA: "a".repeat(40),
        HEAD_SHA: "b".repeat(40),
        RUN_URL: url,
        GITHUB_STEP_SUMMARY: file,
      },
    });
    const text = readFileSync(file, "utf8");
    for (const value of [verdict, "a".repeat(40), "b".repeat(40), url])
      expect(text).toContain(value);
    jobs.forEach((id, i) => expect(text).toContain(`| ${id} | ${results[i] ?? "missing"} |`));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
