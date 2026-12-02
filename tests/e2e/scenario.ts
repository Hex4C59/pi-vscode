// 桌面用例包装：为每条用例创建独立编辑器、记录步骤、截图和失败证据。
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { test } from "vitest";
import { createDesktop } from "./desktop";
import { workbench } from "./workbench";

type Scenario = (context: {
  ui: ReturnType<typeof workbench>;
  desktop: Awaited<ReturnType<typeof createDesktop>>;
  directory: string;
  artifacts: string[];
  step: <T>(name: string, run: () => Promise<T>) => Promise<T>;
}) => Promise<void>;

export type ScenarioOptions = {
  desktop?: (directory: string) => Parameters<typeof createDesktop>[0];
  waitForModel?: boolean;
};

/** 注册一条桌面用例，统一启动、取证和释放编辑器。 */
export function scenario(
  id: string,
  name: string,
  run: Scenario,
  { desktop: desktopOptions, waitForModel = true }: ScenarioOptions = {},
) {
  test(`${id} ${name}`, async () => {
    const directory = resolve(process.env.PI_E2E_REPORT_DIR ?? "test-results/e2e/direct", id);
    await mkdir(directory, { recursive: true });
    const desktop = await createDesktop(desktopOptions?.(directory));
    const steps: string[] = [];
    const artifacts: string[] = [];
    let current = "启动独立编辑器";
    const step = async <T>(name: string, action: () => Promise<T>) => {
      current = name;
      const value = await action();
      steps.push(name);
      return value;
    };
    try {
      const { cdp, page } = await desktop.start();
      steps.push(current);
      const ui = workbench(cdp, page);
      await step(
        waitForModel ? "从命令面板打开辅助侧栏并连接 Pi" : "从命令面板打开辅助侧栏",
        waitForModel ? ui.openSidebar : ui.showSidebar,
      );
      await run({ ui, desktop, directory, artifacts, step });
      artifacts.push(await desktop.screenshot(directory, "screen.png"));
      await writeFile(
        join(directory, "steps.json"),
        JSON.stringify({ id, steps, artifacts }, null, 2),
      );
    } catch (error) {
      artifacts.push(
        ...(await desktop.capture(directory).catch(async (captureError) => {
          await writeFile(join(directory, "capture-error.txt"), String(captureError));
          return ["capture-error.txt"];
        })),
      );
      await writeFile(
        join(directory, "steps.json"),
        JSON.stringify({ id, steps, failedStep: current, artifacts }, null, 2),
      );
      throw new Error(`${id} ${current}\n${String(error)}`, { cause: error });
    } finally {
      await desktop.close();
    }
  });
}

/** 用显式安装的测试插件检查工具审批和权限入口。 */
export function approvalScenario(
  id: string,
  name: string,
  run: Scenario,
  options: ScenarioOptions = {},
) {
  scenario(id, name, run, {
    ...options,
    desktop: (dir) => ({ ...options.desktop?.(dir), approvalFixture: true }),
  });
}
