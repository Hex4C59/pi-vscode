// 设置桌面用例：核对模型、推理档位候选与 Pi 实际生效值在重开和切换会话后仍一致。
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
import { listPiSessions } from "./piSessions";
import { scenario } from "./scenario";

type Ui = Parameters<Parameters<typeof scenario>[2]>[0]["ui"];

type SettingsSnapshot = {
  model?: { provider: string; id: string };
  thinkingLevel?: string;
  models: Array<{ provider: string; id: string }>;
  thinkingLevels: string[];
};

const settingsRecordFile = "settings.jsonl";
const extendedLevels = ["off", "low", "medium", "high", "xhigh", "max"];

/** 读取设置页当前渲染的确认值、模型候选和当前模型的档位候选。 */
function readSettings(ui: Ui) {
  return ui.view<SettingsSnapshot>(`(() => {
    const model = d.querySelector('#settings-model');
    const thinking = d.querySelector('#settings-thinking-level');
    const models = [...d.querySelectorAll('#settings-model-select option')]
      .filter(option => option.value)
      .map(option => {
        const value = JSON.parse(option.value);
        return { provider: value.provider, id: value.id };
      });
    const levels = [...d.querySelectorAll('#settings-thinking-select option')]
      .map(option => option.value)
      .filter(Boolean);
    return {
      model: model?.dataset.provider && model.dataset.modelId
        ? { provider: model.dataset.provider, id: model.dataset.modelId }
        : undefined,
      thinkingLevel: thinking?.textContent?.trim() || undefined,
      models,
      thinkingLevels: levels,
    };
  })()`);
}

/** 读取测试扩展记录的 Pi 实际值，不把页面显示当作 Pi 状态。 */
async function readPiRecords(file: string) {
  const text = await readFile(file, "utf8");
  return text
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as SettingsRecord);
}

/** 等指定会话在 Pi 扩展记录里出现目标模型和档位。 */
async function waitForPiSettings(
  file: string,
  sessionId: string,
  model: { provider: string; id: string },
  thinkingLevel: string,
) {
  return until("Pi 扩展记录目标设置", async () => {
    const record = (await readPiRecords(file))
      .filter((entry) => entry.sessionId === sessionId)
      .at(-1);
    return record?.model?.provider === model.provider &&
      record.model.id === model.id &&
      record.thinkingLevel === thinkingLevel
      ? record
      : undefined;
  });
}

/** 等指定会话在 Pi 扩展记录里出现目标模型，返回当前实际档位。 */
async function waitForPiModel(
  file: string,
  sessionId: string,
  model: { provider: string; id: string },
) {
  return until("Pi 扩展记录目标模型", async () => {
    const record = (await readPiRecords(file))
      .filter((entry) => entry.sessionId === sessionId)
      .at(-1);
    return record?.model?.provider === model.provider && record.model.id === model.id
      ? record
      : undefined;
  });
}

/** 当前测试模型对应的档位候选；非推理模型只有 off。 */
function levelsFor(model: { provider: string; id: string }) {
  return model.provider === toolProvider && model.id === toolThinkingModel
    ? extendedLevels
    : ["off"];
}

/** 核对页面确认值、候选归属和 Pi 扩展记录。 */
async function expectSettings(
  ui: Ui,
  recordFile: string,
  sessionId: string,
  model: { provider: string; id: string },
  thinkingLevel: string,
  levels: string[],
) {
  await until("设置页显示 Pi 确认值", async () => {
    const current = await readSettings(ui);
    return current.model?.provider === model.provider &&
      current.model.id === model.id &&
      current.thinkingLevel === thinkingLevel &&
      current.thinkingLevels.length === levels.length &&
      levels.every((level) => current.thinkingLevels.includes(level))
      ? current
      : undefined;
  });
  const current = await readSettings(ui);
  expect(current.models).toContainEqual(model);
  await waitForPiSettings(recordFile, sessionId, model, thinkingLevel);
  return current;
}

/** 打开设置页并等模型、档位候选加载完成。 */
async function openSettings(ui: Ui) {
  await ui.click("#settings-open");
  await until("设置页与模型候选可见", () =>
    ui.view<boolean>(
      `d.querySelector('#settings')?.checkVisibility() &&
       d.querySelector('#settings-model-select option') &&
       !d.querySelector('#settings-loading')?.checkVisibility()`,
    ),
  );
}

/** 从设置页的下拉列表选择模型，等待 Pi 确认和新候选。 */
async function selectModel(ui: Ui, model: { provider: string; id: string }) {
  const value = JSON.stringify({ provider: model.provider, id: model.id });
  const optionValues = await ui.view<string[]>(
    `[...d.querySelectorAll('#settings-model-select option')].map(option => option.value)`,
  );
  if (!optionValues.includes(value))
    throw new Error(`下拉框缺少模型选项 ${value}，实际=${JSON.stringify(optionValues)}`);
  await ui.selectOption("#settings-model-select", value);
  await until("设置页显示模型确认值", async () => {
    const current = await readSettings(ui);
    if (process.env.PI_E2E_TRACE)
      console.error(
        "TRACE",
        JSON.stringify({
          want: model,
          current,
          error: await ui.view(`d.querySelector('#settings-error')?.textContent ?? ''`),
        }),
      );
    return current.model?.provider === model.provider && current.model.id === model.id
      ? true
      : false;
  });
}

/** 从设置页选择一个可用档位并等待 Pi 确认。 */
async function selectThinkingLevel(ui: Ui, level: string) {
  await ui.selectOption("#settings-thinking-select", level);
  await until("设置提交已开始", () =>
    ui.view<boolean>(`d.querySelector('#settings-loading')?.checkVisibility() ?? false`),
  );
  await until("设置提交已结束", () =>
    ui.view<boolean>(`!(d.querySelector('#settings-loading')?.checkVisibility() ?? false)`),
  );
  await until("设置页显示档位确认值", async () => (await readSettings(ui)).thinkingLevel === level);
}

scenario(
  "E2E-12",
  "设置模型与推理档位，重开和切换会话后保持 Pi 生效值",
  async ({ ui, desktop, directory, artifacts, step }) => {
    const recordFile = join(directory, settingsRecordFile);
    const plainModel = { provider: "e2e", id: "fixture" };
    const firstModel = { provider: toolProvider, id: toolThinkingModel };
    let firstSessionId = "";

    await step("打开 Settings 并核对模型与档位候选", async () => {
      await openSettings(ui);
      // 先把候选写进证据，失败时能直接看出扩展模型有没有出现。
      await writeFile(
        join(directory, "candidates.json"),
        JSON.stringify(await readSettings(ui), null, 2),
      );
      artifacts.push("candidates.json");
      const current = await expectSettings(
        ui,
        recordFile,
        (await ui.session()).id,
        plainModel,
        "off",
        ["off"],
      );
      expect(current.models).toContainEqual(firstModel);
    });

    await step("选择扩展注册的推理模型并核对候选刷新", async () => {
      await selectModel(ui, firstModel);
      firstSessionId = (await ui.session()).id;
      const piSettings = await waitForPiModel(recordFile, firstSessionId, firstModel);
      const current = await expectSettings(
        ui,
        recordFile,
        firstSessionId,
        firstModel,
        piSettings.thinkingLevel,
        extendedLevels,
      );
      expect(current.models).toContainEqual({ provider: toolProvider, id: "fixture-tool-model" });

      await selectModel(ui, plainModel);
      await expectSettings(ui, recordFile, firstSessionId, plainModel, "off", ["off"]);
      await selectModel(ui, firstModel);
      const restored = await waitForPiModel(recordFile, firstSessionId, firstModel);
      await expectSettings(
        ui,
        recordFile,
        firstSessionId,
        firstModel,
        restored.thinkingLevel,
        extendedLevels,
      );
      artifacts.push(await desktop.screenshot(directory, "settings-model.png"));
    });

    await step("选择高档位并核对 Pi 会话记录", async () => {
      await selectThinkingLevel(ui, "high");
      await expectSettings(ui, recordFile, firstSessionId, firstModel, "high", extendedLevels);
      // 设置只改内存状态；先发一条提问让 Pi 把这条会话写到磁盘。
      await ui.click("#settings-back");
      await ui.click("#prompt");
      await ui.type("E2E-12 写入会话文件");
      await ui.enter();
      await until("提问完成并回到空闲", () =>
        ui.view(`!d.querySelector('#new-session')?.disabled`),
      );
      await ui.openSettings();
      await expectSettings(ui, recordFile, firstSessionId, firstModel, "high", extendedLevels);
      const current = await ui.session();
      const sessions = await listPiSessions(desktop);
      const file = sessions.find((session) => session.id === firstSessionId);
      expect(current.id).toBe(firstSessionId);
      expect(file, JSON.stringify(sessions)).toBeTruthy();
      const entries = (await readFile(file!.path, "utf8"))
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line));
      expect(entries.findLast((entry) => entry.type === "model_change")).toMatchObject({
        provider: firstModel.provider,
        modelId: firstModel.id,
      });
      expect(entries.findLast((entry) => entry.type === "thinking_level_change")).toMatchObject({
        thinkingLevel: "high",
      });
    });

    await step("收起重开侧栏并核对设置恢复", async () => {
      await ui.hideSidebar();
      // 重开后页面是新的 target，先附着、等挂载，再等会话快照回来。
      await ui.attachSidebar();
      await until("重开后的侧栏已挂载", () => ui.view(`!!d.querySelector('#new-session')`));
      await until("重开后的侧栏已就绪", async () => Boolean((await ui.session()).id));
      await openSettings(ui);
      await expectSettings(ui, recordFile, firstSessionId, firstModel, "high", extendedLevels);
      artifacts.push(await desktop.screenshot(directory, "settings-reopened.png"));
    });

    await step("新建会话后核对当前会话的设置归属", async () => {
      await ui.click("#settings-back");
      await ui.click("#new-session");
      await until("新会话已显示且设置页已收起", async () => {
        const session = await ui.session();
        return (
          session.id !== firstSessionId &&
          !(await ui.view<boolean>(`d.querySelector('#settings')?.checkVisibility() ?? false`))
        );
      });
      await openSettings(ui);
      const secondSessionId = (await ui.session()).id;
      expect(secondSessionId).not.toBe(firstSessionId);
      await until("Pi 扩展记录新会话设置", async () => {
        const records = await readPiRecords(recordFile);
        return records.findLast((entry) => entry.sessionId === secondSessionId && entry.model);
      });
      const record = (await readPiRecords(recordFile)).findLast(
        (entry) => entry.sessionId === secondSessionId && entry.model,
      )!;
      const secondModel = record.model!;
      await expectSettings(
        ui,
        recordFile,
        secondSessionId,
        secondModel,
        record.thinkingLevel,
        levelsFor(secondModel),
      );
      if (secondModel.provider !== firstModel.provider || secondModel.id !== firstModel.id)
        await selectModel(ui, firstModel);
      const switched = await waitForPiModel(recordFile, secondSessionId, firstModel);
      await expectSettings(
        ui,
        recordFile,
        secondSessionId,
        firstModel,
        switched.thinkingLevel,
        extendedLevels,
      );
      await selectThinkingLevel(ui, "low");
      await expectSettings(ui, recordFile, secondSessionId, firstModel, "low", extendedLevels);
    });

    await step("切回原会话并核对该会话的高档位", async () => {
      await ui.click("#settings-back");
      await ui.openSessionPicker();
      await until("会话选择器包含原会话", async () =>
        (await ui.quickPickItems()).some((item) => item.detail.includes(firstSessionId)),
      );
      await ui.selectQuickPick(
        (await ui.quickPickItems()).find((item) => item.detail.includes(firstSessionId))!.label,
      );
      await until("侧栏切回原会话", async () => (await ui.session()).id === firstSessionId);
      await openSettings(ui);
      await expectSettings(ui, recordFile, firstSessionId, firstModel, "high", extendedLevels);
      const records = await readPiRecords(recordFile);
      await writeFile(
        join(directory, "settings.json"),
        JSON.stringify(
          {
            page: await readSettings(ui),
            records: records.filter((entry) => entry.sessionId === firstSessionId),
          },
          null,
          2,
        ),
      );
      artifacts.push("settings.json");
      artifacts.push(await desktop.screenshot(directory, "settings-restored-session.png"));
    });
  },
  {
    desktop: (directory) => ({
      env: {
        [toolModelUrlEnv]: join(directory, "model-url.txt"),
        [settingsRecordEnv]: join(directory, settingsRecordFile),
      },
      async prepare({ workspace, agentDir, modelUrl }) {
        const extensions = join(workspace, ".pi", "extensions");
        const settingsPath = join(agentDir, "settings.json");
        const settings = JSON.parse(await readFile(settingsPath, "utf8"));
        await mkdir(extensions, { recursive: true });
        await Promise.all([
          copyFile(
            "tests/fixtures/pi-extension-rpc/modelTool.ts",
            join(extensions, "modelTool.ts"),
          ),
          copyFile(
            "tests/fixtures/pi-extension-rpc/settingsRecord.ts",
            join(extensions, "settingsRecord.ts"),
          ),
          writeFile(settingsPath, JSON.stringify({ ...settings, defaultProjectTrust: "always" })),
          writeFile(join(directory, "model-url.txt"), `${modelUrl}\n`),
          writeFile(join(directory, settingsRecordFile), ""),
        ]);
      },
    }),
  },
);
