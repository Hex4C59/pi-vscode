// 命令补全桌面用例：用真实 Pi 核对候选、补全、提交与项目信任。
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "vitest";
import {
  dialogAnswer,
  dialogCommand,
  dialogResult,
  dialogTitle,
} from "../fixtures/pi-extension-rpc/dialogs";
import { until } from "./cdp";
import { scenario, type ScenarioOptions } from "./scenario";
import type { workbench } from "./workbench";

const options = "#command-candidates [role=option]";
const draftValue = "d.querySelector('#prompt').value";
type Ui = ReturnType<typeof workbench>;

const candidateNames = (ui: Ui) =>
  ui.view<string[]>(`[...d.querySelectorAll('${options}')].map(el => el.dataset.name)`);
const highlighted = (ui: Ui) =>
  ui.view<string | undefined>(`d.querySelector('${options}[aria-selected="true"]')?.dataset.name`);
const draftIs = (ui: Ui, text: string) =>
  ui.view<boolean>(`${draftValue} === ${JSON.stringify(text)}`);
const closed = (ui: Ui) => ui.view<boolean>("!d.querySelector('#command-candidates')");

function trustProject(trust: "always" | "never"): ScenarioOptions {
  return {
    desktop: () => ({
      async prepare({ workspace, agentDir }) {
        const extensions = join(workspace, ".pi", "extensions");
        const settingsPath = join(agentDir, "settings.json");
        const settings = JSON.parse(await readFile(settingsPath, "utf8"));
        await mkdir(extensions, { recursive: true });
        await Promise.all([
          copyFile("tests/fixtures/pi-extension-rpc/dialogs.ts", join(extensions, "dialogs.ts")),
          writeFile(settingsPath, JSON.stringify({ ...settings, defaultProjectTrust: trust })),
        ]);
      },
    }),
  };
}

scenario(
  "E2E-20",
  "按名称和描述补全 Pi 命令，提交后应答对话框",
  async ({ ui, desktop, directory, artifacts, step }) => {
    await step("输入斜杠列出命令，Shift+Enter 保留换行", async () => {
      await ui.replaceDraft("/");
      await until("列出发现的扩展命令", async () => {
        const names = await candidateNames(ui);
        return Object.values(dialogCommand).every((name) => names.includes(name));
      });
      await ui.shiftEnter();
      await until("换行仍写入草稿", () => draftIs(ui, "/\n"));
      expect(await closed(ui)).toBe(true);
      expect(await ui.lastPromptResult()).toBeUndefined();
    });

    await step("从草稿开头打开候选，用方向键移动并按 Esc 关闭", async () => {
      await ui.replaceDraft("/FiXtUrE-DIALOG");
      const shown = await until("显示四个项目命令", async () => {
        const names = await candidateNames(ui);
        return names.length === 4 ? names : undefined;
      });
      expect(shown).toEqual(expect.arrayContaining(Object.values(dialogCommand)));
      expect(await highlighted(ui)).toBe(shown[0]);
      await ui.arrowDown();
      await until("高亮移动到下一项", async () => (await highlighted(ui)) === shown[1]);
      await ui.arrowUp();
      await until("高亮返回首项", async () => (await highlighted(ui)) === shown[0]);
      await ui.escape();
      await until("Esc 已关闭候选", () => closed(ui));
      expect(await draftIs(ui, "/FiXtUrE-DIALOG")).toBe(true);
      expect(desktop.model.requests).toEqual([]);
    });

    await step("从描述筛选并用鼠标补全一条命令", async () => {
      await ui.replaceDraft("/确认提示");
      const option = `${options}[data-name="${dialogCommand.confirm}"]`;
      await until("显示命令描述", () =>
        ui.view<boolean>(`d.querySelector('${option}')?.textContent.includes('确认提示')`),
      );
      await ui.click(option);
      await until("点击只补全命令", () => draftIs(ui, `/${dialogCommand.confirm}`));
      expect(await ui.lastPromptResult()).toBeUndefined();
      expect(await ui.view("!d.querySelector('#interaction')?.checkVisibility()")).toBe(true);
    });

    const question = `/${dialogCommand.select} 原样参数`;
    await step("Enter 替换完整命令名，保留参数和输入焦点", async () => {
      await ui.replaceDraft("/选择提示Z 原样参数");
      for (let i = 0; i < "Z 原样参数".length; i++) await ui.arrowLeft();
      await until("按光标前的描述找到选择命令", async () =>
        (await candidateNames(ui)).includes(dialogCommand.select),
      );
      expect(await candidateNames(ui)).toEqual([dialogCommand.select]);
      expect(await ui.view<string>(`d.querySelector('${options}').textContent`)).toContain("项目");
      artifacts.push(await desktop.screenshot(directory, "command-candidates.png"));
      await ui.enter();
      await until("命令名已补全并保留参数", () => draftIs(ui, question));
      expect(await closed(ui)).toBe(true);
      expect(await ui.view("d.activeElement?.id")).toBe("prompt");
      expect(await ui.view("d.querySelector('#prompt').selectionStart")).toBe(
        dialogCommand.select.length + 1,
      );
      expect(await ui.view("!d.querySelector('#interaction')?.checkVisibility()")).toBe(true);
      expect(await ui.lastPromptResult()).toBeUndefined();
      expect(desktop.model.requests).toEqual([]);
    });

    await step("再次提交，由 Pi 执行并等待应答", async () => {
      await ui.enter();
      await until("实际 Pi 选择提示出现", () =>
        ui.view(
          `d.querySelector('#dialog-title')?.textContent === ${JSON.stringify(dialogTitle.select)}`,
        ),
      );
      expect(await ui.view("d.querySelector('.entry.user')?.textContent")).toContain(question);
      await ui.click("#dialog-fields button", dialogAnswer.select);
      const result = dialogResult("select", dialogAnswer.select);
      await until("Pi 确认命令已处理", () =>
        ui.view(`d.querySelector('.entry.notice')?.textContent === ${JSON.stringify(result)}`),
      );
      await until(
        "匹配的成功回执清空草稿",
        async () => (await ui.lastPromptResult())?.accepted === true && (await draftIs(ui, "")),
      );
      artifacts.push(await desktop.screenshot(directory, "command-answered.png"));
    });
  },
  trustProject("always"),
);

scenario(
  "E2E-21",
  "拒绝信任时项目命令不出现，关闭候选后继续提问",
  async ({ ui, desktop, directory, artifacts, step }) => {
    await step("搜索未加载的项目命令，显示空候选", async () => {
      await ui.replaceDraft("/选择提示");
      await until("显示命令空结果", () =>
        ui.view(
          "d.querySelector('#command-candidates')?.parentElement.textContent.includes('没有匹配的命令')",
        ),
      );
      expect(await candidateNames(ui)).toEqual([]);
      expect(desktop.model.requests).toEqual([]);
      artifacts.push(await desktop.screenshot(directory, "command-empty.png"));
    });
    await step("移开焦点关闭候选并发送句中含斜杠的提问", async () => {
      await ui.click("#empty h1");
      await until("候选已关闭", () => closed(ui));
      const text = "请解释路径 /workspace";
      await ui.replaceDraft(text);
      expect(await closed(ui)).toBe(true);
      await ui.enter();
      await until("普通提问送达模型", () =>
        desktop.model.requests.some((request) => request.role === "user" && request.text === text),
      );
      await ui.waitForModel();
    });
  },
  trustProject("never"),
);
