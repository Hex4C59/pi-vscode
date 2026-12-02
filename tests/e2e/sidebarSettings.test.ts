// 模型桌面用例：通过真实 Pi 设置回执核对具名档位、会话与草稿。
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "vitest";
import {
  toolModelUrlEnv,
  toolProvider,
  toolThinkingModel,
} from "../fixtures/pi-extension-rpc/modelTool";
import {
  settingsRecordEnv,
  type SettingsRecord,
} from "../fixtures/pi-extension-rpc/settingsRecord";
import { until } from "./cdp";
import { scenario } from "./scenario";

scenario(
  "E2E-32",
  "在窄侧栏选择模型与具名档位并保留草稿",
  async ({ ui, desktop, directory, artifacts, step }) => {
    const id = (await ui.session()).id;
    const draft = "继续处理这个任务";
    await ui.replaceDraft("E2E 慢速回复");
    await ui.enter();
    await until("Pi 正在生成回复", () =>
      ui.view(
        "!!d.querySelector('#stop') && d.querySelector('.assistant')?.textContent.includes('正在流式输出')",
      ),
    );
    await ui.replaceDraft(draft);
    await step("运行中切换权限并继续同一任务", async () => {
      expect(await ui.view("d.querySelector('#permission-mode')?.disabled")).toBe(false);
      await ui.click("#permission-mode");
      await ui.click('#permission-menu button[data-mode="review-next"]');
      await until("Pi 确认权限，当前任务仍可停止", () =>
        ui.view(
          "d.querySelector('#permission-mode').textContent.includes('review-next') && !!d.querySelector('#stop:enabled')",
        ),
      );
    });
    await step("窄侧栏选择提供方和模型", async () => {
      await ui.resizeSidebar(280);
      await ui.openModelPicker();
      await ui.click("#picker-search");
      await ui.type(toolProvider);
      expect(await ui.view("d.querySelectorAll('#model-provider button').length")).toBe(1);
      await ui.arrowDown();
      await ui.enter();
      await until("已按键进入 Provider", () =>
        ui.view("d.querySelector('#model-list')?.checkVisibility()"),
      );
      artifacts.push(
        await desktop.screenshot(directory, "model-list.png", await ui.sidebarBounds()),
      );
      await ui.click("#picker-back");
      artifacts.push(
        await desktop.screenshot(directory, "provider-list.png", await ui.sidebarBounds()),
      );
      await ui.selectModel(`${toolProvider}/${toolThinkingModel}`);
      await ui.click("#model-effort-trigger");
      await until("新模型档位已就绪", () =>
        ui.view("d.querySelector('#thinking-level:enabled') !== null"),
      );
      expect(
        await ui.view(
          "d.querySelector('#model-popover').getBoundingClientRect().right <= d.defaultView.innerWidth+1",
        ),
      ).toBe(true);
    });
    await step("Pi 确认每个档位，草稿和会话保持一致", async () => {
      for (const level of ["medium", "high", "max"]) {
        await ui.click("#thinking-level");
        await ui.click(`button[data-level="${level}"]`);
        await until("Pi 确认 " + level, async () => {
          const records = (await readFile(join(directory, "settings.jsonl"), "utf8"))
            .trim()
            .split("\n")
            .filter(Boolean)
            .map((line) => JSON.parse(line) as SettingsRecord);
          const last = records.filter((entry) => entry.sessionId === id).at(-1);
          return last?.model?.id === toolThinkingModel && last.thinkingLevel === level;
        });
      }
      artifacts.push(
        await desktop.screenshot(directory, "model-level.png", await ui.sidebarBounds()),
      );
      await ui.escape();
      expect(await ui.view("d.querySelector('#prompt').value")).toBe(draft);
      expect((await ui.session()).id).toBe(id);
      await ui.click("#stop");
      await until("当前任务可正常停止", () =>
        ui.view(
          "!d.querySelector('#stop')?.checkVisibility() && [...d.querySelectorAll('.notice')].some(el => el.textContent === '已停止。')",
        ),
      );
    });
  },
  {
    desktop: (directory) => ({
      env: {
        [toolModelUrlEnv]: join(directory, "model-url.txt"),
        [settingsRecordEnv]: join(directory, "settings.jsonl"),
      },
      async prepare({ workspace, agentDir, modelUrl }) {
        const extensions = join(workspace, ".pi", "extensions");
        await mkdir(extensions, { recursive: true });
        const path = join(agentDir, "settings.json");
        const settings = JSON.parse(await readFile(path, "utf8"));
        await Promise.all([
          copyFile("tests/fixtures/permissionsCommand.ts", join(extensions, "permissions.ts")),
          copyFile(
            "tests/fixtures/pi-extension-rpc/modelTool.ts",
            join(extensions, "modelTool.ts"),
          ),
          copyFile(
            "tests/fixtures/pi-extension-rpc/settingsRecord.ts",
            join(extensions, "settingsRecord.ts"),
          ),
          writeFile(path, JSON.stringify({ ...settings, defaultProjectTrust: "always" })),
          writeFile(join(directory, "model-url.txt"), modelUrl + "\n"),
          writeFile(join(directory, "settings.jsonl"), ""),
        ]);
      },
    }),
  },
);
