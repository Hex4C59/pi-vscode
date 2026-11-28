// 粘贴截图桌面用例：以真实剪贴板和 Pi 请求验证快照、草稿与替换。
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "vitest";
import { originalText } from "../fixtures/fake-model-server";
import { pixelPng } from "../fixtures/imageAttachment";
import { until } from "./cdp";
import { scenario } from "./scenario";
import type { workbench } from "./workbench";

type Ui = ReturnType<typeof workbench>;
const clipboardLabel = "剪贴板截图";
const imageModel = "fixture-image";
const labels = (ui: Ui) =>
  ui.view<string[]>(
    "[...d.querySelectorAll('#references [data-kind=image] .reference-label')].map(el => el.textContent)",
  );
const draft = (ui: Ui) => ui.view<string>("d.querySelector('#prompt').value");
const previewLoaded = (ui: Ui) =>
  ui.view<boolean>(
    `(() => {
      const image = d.querySelector('#references [data-kind=image] img');
      return Boolean(image && image.complete && image.naturalWidth > 0);
    })()`,
  );

async function imageLabel(ui: Ui, name = clipboardLabel) {
  await until(`显示 ${name} 图片标签`, async () => {
    const images = await labels(ui);
    return images.length === 1 && images[0] === name;
  });
  await until(`${name} 缩略图已加载`, () => previewLoaded(ui));
}

scenario(
  "E2E-24",
  "粘贴系统截图、保留文字引用，切换模型后发送原始字节",
  async ({ ui, desktop, directory, artifacts, step }) => {
    const question = "请解释剪贴板里的截图";
    const before = pixelPng(1, 2, 3);
    const after = pixelPng(4, 5, 6);
    const image = await step("粘贴普通文字和两张截图，后一张替换前一张", async () => {
      await ui.replaceDraft("");
      expect(await ui.pasteClipboard(question)).toEqual({ trusted: true, text: question });
      await until("普通文本已粘贴到草稿", async () => (await draft(ui)) === question);
      const first = await ui.pasteClipboard(before);
      expect(first).toMatchObject({
        trusted: true,
        image: expect.stringMatching(/^data:image\/png;base64,/),
      });
      await imageLabel(ui);
      const second = await ui.pasteClipboard(after);
      expect(second.trusted).toBe(true);
      expect(second.image).toMatch(/^data:image\/png;base64,/);
      expect(second.image).not.toBe(first.image);
      await imageLabel(ui);
      expect(await draft(ui)).toBe(question);
      return second.image;
    });

    await step("加入文字引用，文本模型拒绝后侧栏重开仍可用", async () => {
      await ui.replaceDraft(`${question} @fixture`);
      await ui.click("#file-candidates [role=option]", "fixture.txt");
      await ui.click("#send");
      await until("提示当前模型不支持图片", () =>
        ui.view("d.querySelector('#prompt-error')?.textContent.includes('模型不支持图片')"),
      );
      expect(desktop.model.requests).toEqual([]);
      await ui.hideSidebar();
      await ui.openSidebar();
      expect(await draft(ui)).toBe(`${question} `);
      await imageLabel(ui);
      expect(
        await ui.view(
          "d.querySelector('#references [data-kind=file] .reference-label').textContent",
        ),
      ).toBe("fixture.txt");
      artifacts.push(await desktop.screenshot(directory, "clipboard-and-file.png"));
    });

    await step("切换图片模型并核对真实 Pi 发送的截图字节", async () => {
      await ui.openSettings();
      await ui.selectModel(`e2e/${imageModel}`);
      await ui.backToChat();
      await ui.click("#send");
      const request = await until("回环模型收到图文提问", () =>
        desktop.model.requests.find(
          ({ role, text }) => role === "user" && text.startsWith(question),
        ),
      );
      expect(request.text).toContain(originalText);
      expect(request.images).toEqual([image]);
      await until(
        "匹配回执清空草稿和引用",
        async () =>
          (await ui.lastPromptResult())?.accepted === true &&
          (await draft(ui)) === "" &&
          (await ui.view<number>("d.querySelectorAll('#references li').length")) === 0,
      );
      await writeFile(
        join(directory, "model-request.json"),
        `${JSON.stringify(request, null, 2)}\n`,
      );
      artifacts.push("model-request.json");
      await ui.waitForModel();
    });

    await step("整窗重载后重新粘贴，替换为本地图片并移除", async () => {
      const path = join(desktop.workspace, "保存的截图.png");
      await writeFile(path, before);
      await ui.replaceDraft(question);
      await ui.pasteClipboard(after);
      await imageLabel(ui);
      await ui.reloadWindow();
      await ui.openSidebar();
      expect(await draft(ui)).toBe(question);
      expect(await labels(ui)).toEqual([]);
      await ui.pasteClipboard(after);
      await imageLabel(ui);
      await ui.chooseContextTool("#attach-image");
      await ui.typeInInputBox(path);
      await ui.selectQuickPick("保存的截图.png");
      await imageLabel(ui, "保存的截图.png");
      await ui.pasteClipboard(after);
      await imageLabel(ui);
      await ui.click(`button[aria-label="移除引用 ${clipboardLabel}"]`);
      expect(await labels(ui)).toEqual([]);
      expect(await draft(ui)).toBe(question);
    });
  },
  {
    desktop: () => ({
      async prepare({ agentDir, modelUrl }) {
        await writeFile(
          join(agentDir, "models.json"),
          JSON.stringify({
            providers: {
              e2e: {
                baseUrl: modelUrl,
                api: "openai-completions",
                apiKey: "e2e-placeholder",
                models: [
                  { id: "fixture", input: ["text"] },
                  { id: imageModel, input: ["text", "image"] },
                ],
              },
            },
          }),
        );
      },
    }),
  },
);
