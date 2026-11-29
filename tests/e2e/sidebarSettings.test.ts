// 输入区模型桌面用例：核对模型选择与推理档位滑块保留当前会话草稿。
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
import { connectCdp, until } from "./cdp";
import { scenario } from "./scenario";

type Ui = Parameters<Parameters<typeof scenario>[2]>[0]["ui"];

const settingsRecordFile = "settings.jsonl";
const extendedLevels = ["off", "low", "medium", "high", "xhigh", "max"];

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

const settingsScenario: NonNullable<Parameters<typeof scenario>[3]> = {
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
        copyFile("tests/fixtures/pi-extension-rpc/modelTool.ts", join(extensions, "modelTool.ts")),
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
};

/** 把鼠标事件发到同一测试窗口的 Webview，让 Chromium 执行原生 range 拖动。 */
async function dragThinkingToMax(ui: Ui, agentDir: string) {
  const [port, path] = (await readFile(join(agentDir, "../profile/DevToolsActivePort"), "utf8"))
    .trim()
    .split(/\r?\n/);
  const cdp = await connectCdp(`ws://127.0.0.1:${port}${path}`);
  try {
    const url = await ui.view<string>("location.href");
    const { sessionId } = await cdp.attach("当前侧栏", (target) => target.url === url);
    const { start, end, y } = await ui.view<{ start: number; end: number; y: number }>(`(() => {
      const range = d.querySelector('#thinking-slider');
      const rect = range.getBoundingClientRect();
      const frame = document.querySelector('#active-frame')?.getBoundingClientRect();
      const left = rect.left + (frame?.left ?? 0);
      const fraction = (range.valueAsNumber - Number(range.min)) / (Number(range.max) - Number(range.min));
      return { start: left + rect.width * fraction, end: left + rect.width - 1,
        y: rect.top + rect.height / 2 + (frame?.top ?? 0) };
    })()`);
    const mouse = (type: string, x: number, buttons: number) =>
      cdp.command("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons }, sessionId);
    await mouse("mousePressed", start, 1);
    await mouse("mouseMoved", (start + end) / 2, 1);
    await mouse("mouseMoved", end, 1);
    await mouse("mouseReleased", end, 0);
  } finally {
    cdp.close();
  }
}

scenario(
  "E2E-32",
  "在输入框选择模型和推理档位并保留草稿",
  async ({ ui, desktop, directory, artifacts, step }) => {
    const model = { provider: toolProvider, id: toolThinkingModel };
    const file = join(directory, settingsRecordFile);
    const draft = "继续处理这个任务";
    const session = (await ui.session()).id;
    const slider = "#thinking-slider[type=range]";
    const capture = async (name: string) => {
      artifacts.push(await desktop.screenshot(directory, name, await ui.sidebarBounds()));
    };
    const openPicker = async () => {
      await ui.click("#composer #model-effort-trigger");
      await until("原生模型弹窗已打开", () =>
        ui.view(`d.querySelector('#model-popover')?.matches(':popover-open')`),
      );
      expect(await ui.view(`!!d.querySelector('#model-current')?.checkVisibility()`)).toBe(true);
      expect(await ui.view(`!!d.querySelector('#model-list')?.checkVisibility()`)).toBe(false);
      await until("菜单展开动画已结束且模型标题可操作", () =>
        ui.view(`d.querySelector('#model-current:enabled') &&
          !d.querySelector('#model-popover').getAnimations().some(animation => animation.playState === 'running')`),
      );
    };
    const waitClosed = () =>
      until("模型菜单关闭", () =>
        ui.view(`!d.querySelector('#model-popover').matches(':popover-open')`),
      );
    const expectDraft = async () => {
      expect(await ui.view(`d.querySelector('#prompt').value`)).toBe(draft);
      expect((await ui.session()).id).toBe(session);
      expect(desktop.model.requests).toHaveLength(0);
    };
    const expectLevel = async (level: "medium" | "high" | "max", label: string) => {
      const index = extendedLevels.indexOf(level);
      await waitForPiSettings(file, session, model, level);
      await until(`输入区已确认 ${level}，滑杆可继续操作`, () =>
        ui.view(`d.querySelector('#model-popover').matches(':popover-open') &&
          d.querySelector('${slider}:enabled')?.valueAsNumber === ${index} &&
          d.querySelector('${slider}').getAttribute('aria-valuetext') === ${JSON.stringify(label)} &&
          d.querySelector('.thinking-current').textContent.trim() === ${JSON.stringify(label)}`),
      );
      await expectDraft();
    };
    artifacts.push(settingsRecordFile);
    await ui.replaceDraft(draft);
    await step("在不同宽度的侧栏中，从模型按钮打开紧凑浮窗", async () => {
      for (const width of [280, 400, 640]) {
        await ui.resizeSidebar(width);
        await openPicker();
        const layout = await ui.view<{
          menuWidth: number;
          height: number;
          gap: number;
          fits: boolean;
        }>(`(() => {
          const menu = d.querySelector('#model-popover').getBoundingClientRect();
          const trigger = d.querySelector('#model-effort-trigger').getBoundingClientRect();
          return { menuWidth: menu.width, height:menu.height, gap:trigger.top-menu.bottom,
            fits: menu.left >= 0 && menu.right <= ${width} + 1 && d.documentElement.scrollWidth <= ${width} + 1 };
        })()`);
        expect(layout.menuWidth, JSON.stringify(layout)).toBeLessThanOrEqual(249);
        expect(layout.height).toBeLessThanOrEqual(90);
        expect(layout.gap).toBeGreaterThanOrEqual(0);
        expect(layout.gap).toBeLessThanOrEqual(8);
        expect(layout.fits).toBe(true);
        if (width === 280) await capture("picker-280.png");
        await ui.escape();
        await waitClosed();
        await expectDraft();
      }
    });
    await step("展开当前模型的列表，选中推理模型后自动收起", async () => {
      await openPicker();
      await ui.click("#model-current");
      const choice = `#model-list button[data-model-id="${model.id}"][data-provider="${model.provider}"]`;
      await until("列表展示指定提供方的推理模型", () =>
        ui.view(`d.querySelector(${JSON.stringify(choice + ":enabled")})?.checkVisibility()`),
      );
      await capture("model-list-640.png");
      await ui.click(choice);
      await waitClosed();
      await waitForPiModel(file, session, model);
      await expectDraft();
    });
    await step("重新展开，原生 change 选中档，再用方向键选高档", async () => {
      await openPicker();
      await until("当前模型的滑杆就绪", () =>
        ui.view(`d.querySelector('${slider}:enabled')?.max === '${extendedLevels.length - 1}'`),
      );
      const medium = extendedLevels.indexOf("medium");
      await ui.view(`(() => {
        const range = d.querySelector('${slider}');
        range.valueAsNumber = ${medium};
        range.dispatchEvent(new d.defaultView.Event('change', { bubbles: true }));
      })()`);
      await expectLevel("medium", "中");
      await ui.view(`d.querySelector('${slider}').focus()`);
      await ui.arrowUp();
      await expectLevel("high", "高");
    });
    await step("拖动到 max，核对浏览器 change、Pi 实际值和草稿，保存最高档截图", async () => {
      await ui.view(`d.querySelector('${slider}').addEventListener('change', event => {
        if (event.isTrusted) d.defaultView.piDraggedValue = event.target.valueAsNumber;
      }, { once: true })`);
      await dragThinkingToMax(ui, desktop.agentDir);
      await expectLevel("max", "最大");
      expect(await ui.view(`d.defaultView.piDraggedValue`)).toBe(extendedLevels.indexOf("max"));
      await capture("compact-picker-640.png");
      await ui.escape();
      await waitClosed();
      await expectDraft();
    });
  },
  settingsScenario,
);
