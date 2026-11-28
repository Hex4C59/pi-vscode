// 桌面用例：回答命令提示时，只清除没有继续编辑的草稿。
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
import { scenario } from "./scenario";

type Ui = Parameters<Parameters<typeof scenario>[2]>[0]["ui"];

/** 读取草稿、选择提示和提问结果，供每个步骤留下同一组证据。 */
async function readDraftState(ui: Ui, submitted: string) {
  const [edited, session, promptResult, interactionVisible] = await Promise.all([
    ui.view<string>(`d.querySelector('#prompt')?.value ?? ''`),
    ui.session(),
    ui.lastPromptResult(),
    ui.view<boolean>(`d.querySelector('#interaction')?.checkVisibility() ?? false`),
  ]);
  return { submitted, edited, actual: edited, session, promptResult, interactionVisible };
}

scenario(
  "E2E-13",
  "选择提示等待期间改回提交文本，回答后仍保留草稿",
  async ({ ui, desktop, directory, artifacts, step }) => {
    const command = dialogCommand.select;
    const submitted = `/${command}`;
    const temporary = "等待提示时临时修改的中文草稿";
    const expectedNotice = dialogResult("select", dialogAnswer.select);
    const evidence = async (state: Awaited<ReturnType<typeof readDraftState>>) => {
      await writeFile(join(directory, "draft.json"), `${JSON.stringify(state, null, 2)}\n`);
      artifacts.push("draft.json");
    };
    const interactionVisible = () =>
      ui.view<boolean>(`d.querySelector('#interaction')?.checkVisibility() ?? false`);
    const noticeVisible = () =>
      ui.view<boolean>(`[...d.querySelectorAll('.entry.notice')]
        .some(el => el.textContent.trim() === ${JSON.stringify(expectedNotice)})`);

    await step("从命令选择器提交 select 命令", async () => {
      await ui.chooseContextTool("#command");
      await until("命令选择器已打开", ui.quickPickOpen);
      await ui.filterQuickPick(command);
      await until("筛选出 select 命令", async () => (await ui.quickPickItems()).length === 1);
      expect(await ui.quickPickItems()).toMatchObject([{ label: command }]);
      await ui.selectQuickPick(command);
      await until("选择命令填入草稿", async () => {
        return (await ui.view<string>(`d.querySelector('#prompt')?.value ?? ''`)) === submitted;
      });
      await ui.click("#prompt");
      await ui.enter();
    });

    const waiting = await step("确认选择提示等待且提问尚未返回", async () => {
      await until("选择提示可见", async () => {
        return (
          (await interactionVisible()) &&
          (await ui.view(`d.querySelector('#dialog-title')?.textContent`)) === dialogTitle.select &&
          (await ui.view<boolean>(`[...d.querySelectorAll('#dialog-fields button')]
            .some(el => el.textContent.trim() === ${JSON.stringify(dialogAnswer.select)})`))
        );
      });
      expect(await ui.lastPromptResult(), "回答选择提示前不能收到提问接受结果").toBeUndefined();
      return readDraftState(ui, submitted);
    });
    expect(waiting).toMatchObject({ edited: submitted, interactionVisible: true });
    expect(waiting.session.id).not.toBe("");
    await evidence(waiting);
    artifacts.push(await desktop.screenshot(directory, "waiting.png"));

    await step("等待提示时把草稿临时改成中文文本", async () => {
      await ui.replaceDraft(temporary);
      const state = await readDraftState(ui, submitted);
      expect(state).toMatchObject({
        edited: temporary,
        interactionVisible: true,
        promptResult: undefined,
      });
      await evidence(state);
    });

    await step("继续编辑并改回完全相同的提交文本", async () => {
      await ui.replaceDraft(submitted);
      const state = await readDraftState(ui, submitted);
      expect(state).toMatchObject({
        edited: submitted,
        interactionVisible: true,
        promptResult: undefined,
      });
      await evidence(state);
      artifacts.push(await desktop.screenshot(directory, "edited-back.png"));
    });

    await step("回答选择提示并确认预设通知", async () => {
      await ui.click("#dialog-fields button", dialogAnswer.select);
      await until("显示 select 命令的预设通知", noticeVisible);
      expect(await ui.lastPromptResult(), "命令接受后应返回提问结果").toEqual({ accepted: true });
      await until("命令结算并恢复空闲", () =>
        ui.view<boolean>(
          `!d.querySelector('#interaction')?.checkVisibility() && !d.querySelector('#new-session')?.disabled`,
        ),
      );
    });

    await step("回答提示后保留编辑过的草稿", async () => {
      const state = await readDraftState(ui, submitted);
      await evidence(state);
      artifacts.push(await desktop.screenshot(directory, "answered.png"));
      expect(state).toMatchObject({
        promptResult: { accepted: true },
        interactionVisible: false,
      });
      expect(
        state.edited,
        `提交后编辑又改回原文，仍应保留 ${JSON.stringify(submitted)}；实际=${JSON.stringify(state.edited)}`,
      ).toBe(submitted);
      expect(state.session.id).toBe(waiting.session.id);
    });

    await step("核对 artifacts 记录了最终草稿和截图", async () => {
      const recorded = JSON.parse(await readFile(join(directory, "draft.json"), "utf8"));
      expect(recorded).toMatchObject({
        submitted,
        edited: submitted,
        actual: submitted,
        promptResult: { accepted: true },
        interactionVisible: false,
      });
      expect(artifacts).toEqual(
        expect.arrayContaining(["draft.json", "waiting.png", "edited-back.png", "answered.png"]),
      );
    });
  },
  {
    desktop: () => ({
      async prepare({ workspace, agentDir }) {
        const extensions = join(workspace, ".pi", "extensions");
        const settingsPath = join(agentDir, "settings.json");
        const settings = JSON.parse(await readFile(settingsPath, "utf8"));
        await mkdir(extensions, { recursive: true });
        await Promise.all([
          copyFile("tests/fixtures/pi-extension-rpc/dialogs.ts", join(extensions, "dialogs.ts")),
          writeFile(settingsPath, JSON.stringify({ ...settings, defaultProjectTrust: "always" })),
        ]);
      },
    }),
  },
);
