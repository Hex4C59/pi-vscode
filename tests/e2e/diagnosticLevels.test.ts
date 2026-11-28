// 四级诊断桌面验收：从实际 Quick Pick、草稿预览到回环模型核对同一份消息。
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { expect } from "vitest";
import { until } from "./cdp";
import { scenario } from "./scenario";

const file = "diagnostic-levels.txt";
const labels = ["错误", "警告", "信息", "提示"];
const levels = ["Error", "Warning", "Information", "Hint"];
const message = "请检查此表达式";
scenario(
  "E2E-29",
  "选择混合诊断，并逐项核对四种等级的预览和模型请求",
  async ({ ui, desktop, step, directory, artifacts }) => {
    await step("混合候选显示等级、位置和原文，允许只选择提示", async () => {
      await ui.openEditorFile(file, 5);
      await until("测试提供方已报告诊断", ui.hasEditorError);
      await ui.chooseContextTool("#attach-diagnostic");
      await until("诊断选择器列出四项", async () => (await ui.quickPickItems()).length === 4);
      const choices = await ui.quickPickItems();
      expect(choices.map((i) => i.label)).toEqual(labels.map((label) => `${label} · 5:1`));
      expect(choices.map((i) => i.detail)).toEqual(labels.map(() => message));
      await ui.selectQuickPick("提示 · 5:1");
      await until("只加入被选中的提示", () =>
        ui.view(
          `d.querySelectorAll('#references li').length===1 && d.querySelector('#references summary')?.innerText.includes('提示')`,
        ),
      );
      await ui.click('#references button[aria-label^="移除引用"]');
    });
    for (const [i, level] of levels.entries()) {
      const line = i + 1;
      await step(`单独添加${labels[i]}并核对模型请求中的 ${level}`, async () => {
        await ui.focusEditorLine(file, line);
        await ui.chooseContextTool("#attach-diagnostic");
        await ui.click("#references summary", `${file}:${line} · ${labels[i]}`);
        expect(
          await ui.view(
            `d.querySelector('#references details[open] .diagnostic-message')?.innerText`,
          ),
        ).toBe(message);
        await ui.replaceDraft("解释此表达式");
        await ui.click("#send");
        const req = await until(`模型收到 ${level}`, () => desktop.model.requests[i]);
        expect(req.text).toContain(`${file}:${line} · ${level}`);
        expect(req.text).toContain(message);
        expect(req.text).toContain(`line ${line}`);
        await ui.waitForModel();
      });
    }
    await writeFile(
      join(directory, "model-requests.json"),
      JSON.stringify(desktop.model.requests, null, 2),
    );
    artifacts.push("model-requests.json");
  },
  {
    desktop: () => ({
      fixtureExtension: resolve("tests/fixtures/diagnosticProvider"),
      async prepare({ workspace }) {
        await writeFile(join(workspace, file), "line 1\nline 2\nline 3\nline 4\nline 5\n");
      },
    }),
  },
);
