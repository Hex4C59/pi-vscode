// 图片附件桌面用例：用实际文件选择器和 Pi 核对发送内容以及失败后的草稿。
import { unlink, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { expect } from "vitest";
import { originalText } from "../fixtures/fake-model-server";
import { pixelPng } from "../fixtures/imageAttachment";
import { until } from "./cdp";
import { scenario, type ScenarioOptions } from "./scenario";
import type { workbench } from "./workbench";

type Ui = ReturnType<typeof workbench>;
const pickerButton = "#attach-image";
const imageModel = "fixture-image";
const imageTag = '#references [data-kind="image"]';
const modelImageUrl = (bytes: Buffer) => `data:image/png;base64,${bytes.toString("base64")}`;

function options(model: "fixture" | typeof imageModel): ScenarioOptions {
  return {
    desktop: () => ({
      async prepare({ agentDir, modelUrl }) {
        await Promise.all([
          writeFile(
            join(agentDir, "settings.json"),
            JSON.stringify({ defaultProvider: "e2e", defaultModel: model }),
          ),
          writeFile(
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
          ),
        ]);
      },
    }),
  };
}

function imageLabels(ui: Ui) {
  return ui.view<string[]>(
    `[...d.querySelectorAll(${JSON.stringify(imageTag)})].map(el => el.querySelector('.reference-label').textContent)`,
  );
}

function draftText(ui: Ui) {
  return ui.view<string>("d.querySelector('#prompt').value");
}

function previewLoaded(ui: Ui) {
  return ui.view<boolean>(
    `(() => {
      const image = d.querySelector('#references [data-kind="image"] img');
      return Boolean(image && image.complete && image.naturalWidth > 0);
    })()`,
  );
}

async function chooseImage(ui: Ui, file: string) {
  await ui.chooseContextTool(pickerButton);
  await ui.typeInInputBox(file);
  await ui.selectQuickPick(basename(file));
  await until(`显示 ${basename(file)} 图片附件`, async () => {
    const labels = await imageLabels(ui);
    return labels.length === 1 && labels[0] === basename(file);
  });
  await until(`${basename(file)} 缩略图已加载`, () => previewLoaded(ui));
}

scenario(
  "E2E-22",
  "选择本地图片，与文字引用同发，移除后继续提问",
  async ({ ui, desktop, directory, artifacts, step }) => {
    const outside = join(desktop.workspace, "..", "外部截图.png");
    const another = join(desktop.workspace, "窗口截图.png");
    const question = "请解释截图及文字引用";
    const updated = pixelPng(7, 113, 229);
    await Promise.all([writeFile(outside, pixelPng()), writeFile(another, pixelPng())]);

    await step("选择工作区外的图片并取消下一次选择", async () => {
      await ui.replaceDraft(question);
      await chooseImage(ui, outside);
      await ui.chooseContextTool(pickerButton);
      await until("文件选择器可取消", ui.quickPickOpen);
      await ui.cancelInputBox();
      await until("已取消文件选择", async () => !(await ui.quickPickOpen()));
      expect(await imageLabels(ui)).toEqual([basename(outside)]);
      expect(await draftText(ui)).toBe(question);
      expect(desktop.model.requests).toEqual([]);
    });

    await step("替换图片并加入 @ 文件，提交后核对真实模型请求", async () => {
      await chooseImage(ui, another);
      await ui.replaceDraft(`${question} @fixture`);
      await ui.click("#file-candidates [role=option]", "fixture.txt");
      await until(
        "草稿已同时选中图片和文字引用",
        async () => (await ui.view<number>("d.querySelectorAll('#references li').length")) === 2,
      );
      artifacts.push(await desktop.screenshot(directory, "image-and-file.png"));
      await writeFile(another, updated);
      await ui.click("#send");
      const request = await until("模型收到带引用的提问", () =>
        desktop.model.requests.find(
          ({ role, text }) => role === "user" && text.startsWith(question),
        ),
      );
      expect(request.text).toContain(JSON.stringify("fixture.txt"));
      expect(request.text).toContain(originalText);
      expect(request.images).toEqual([modelImageUrl(updated)]);
      expect(request.text).not.toContain(desktop.workspace);
      await writeFile(
        join(directory, "model-request.json"),
        `${JSON.stringify(request, null, 2)}\n`,
      );
      artifacts.push("model-request.json");
      await until(
        "匹配的回执清空草稿和附件",
        async () =>
          (await ui.lastPromptResult())?.accepted === true &&
          (await draftText(ui)) === "" &&
          (await ui.view<number>("d.querySelectorAll('#references li').length")) === 0,
      );
      await ui.waitForModel();
    });

    await step("移除图片并提交纯文字", async () => {
      const text = "核对移除附件后的普通提问";
      await ui.replaceDraft(text);
      await chooseImage(ui, outside);
      await ui.click(`button[aria-label="移除引用 ${basename(outside)}"]`);
      expect(await imageLabels(ui)).toEqual([]);
      await ui.click("#send");
      const request = await until("模型收到纯文字", () =>
        desktop.model.requests.find((request) => request.role === "user" && request.text === text),
      );
      expect(request.images).toBeUndefined();
      await ui.waitForModel();
    });
  },
  options(imageModel),
);

scenario(
  "E2E-23",
  "文本模型和文件读取失败保留图片，切换模型并恢复文件后重试",
  async ({ ui, desktop, directory, artifacts, step }) => {
    const path = join(desktop.workspace, "待重试.png");
    const question = "请看我选的截图";
    const image = pixelPng();
    await writeFile(path, image);
    const verifyFailure = async (error: string) => {
      await ui.click("#send");
      await until(error, () =>
        ui.view<boolean>(
          `d.querySelector('#prompt-error')?.textContent.includes(${JSON.stringify(error)})`,
        ),
      );
      expect(await ui.lastPromptResult()).toMatchObject({ accepted: false });
      expect(await draftText(ui)).toBe(question);
      expect(await imageLabels(ui)).toEqual([basename(path)]);
      expect(desktop.model.requests).toEqual([]);
    };

    await step("用文本模型发送图片后查看错误与保留的草稿", async () => {
      await ui.replaceDraft(question);
      await chooseImage(ui, path);
      await verifyFailure("模型不支持图片");
      artifacts.push(await desktop.screenshot(directory, "text-model-error.png"));
    });

    await step("切到图片模型，删除图片后确认读取错误", async () => {
      await ui.openSettings();
      await ui.selectModel(`e2e/${imageModel}`);
      await ui.backToChat();
      await ui.waitForModel();
      await unlink(path);
      await verifyFailure(`${basename(path)}：文件已删除`);
      artifacts.push(await desktop.screenshot(directory, "image-read-error.png"));
    });

    await step("重开侧栏，恢复图片并使用原附件重试", async () => {
      await ui.hideSidebar();
      await ui.openSidebar();
      expect(await imageLabels(ui)).toEqual([basename(path)]);
      expect(await draftText(ui)).toBe(question);
      await writeFile(path, image);
      await ui.click("#send");
      const request = await until("模型收到重试的问题和图片", () =>
        desktop.model.requests.find(({ role, text }) => role === "user" && text === question),
      );
      expect(request.images).toEqual([modelImageUrl(image)]);
      await until(
        "成功回执清空草稿和图片",
        async () =>
          (await ui.lastPromptResult())?.accepted === true &&
          (await draftText(ui)) === "" &&
          (await imageLabels(ui)).length === 0,
      );
      await ui.waitForModel();
      await writeFile(
        join(directory, "model-request.json"),
        `${JSON.stringify(request, null, 2)}\n`,
      );
      artifacts.push("model-request.json");
    });

    await step("整窗重载后恢复文字并重新选择图片", async () => {
      await ui.replaceDraft(question);
      await chooseImage(ui, path);
      await ui.reloadWindow();
      await ui.openSidebar();
      await until("宿主重载后保留草稿文字", async () => (await draftText(ui)) === question);
      expect(await imageLabels(ui)).toEqual([]);
      await chooseImage(ui, path);
    });
  },
  options("fixture"),
);
