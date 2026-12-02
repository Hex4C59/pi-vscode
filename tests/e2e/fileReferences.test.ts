// 文件引用桌面用例：核对键盘选择、模型请求、Diff 和失败后的草稿恢复。
import { readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "vitest";
import { editedText, originalText } from "../fixtures/fake-model-server";
import { until } from "./cdp";
import { approvalScenario, scenario } from "./scenario";
import type { workbench } from "./workbench";

type Ui = ReturnType<typeof workbench>;
const options = "#file-candidates [role=option]";
const removedFile = "fixture2.txt";
const removedText = "这个文件已经从草稿移除。";

async function fileOptions(ui: Ui) {
  return ui.view<string[]>(
    `[...d.querySelectorAll('${options}')].map(el => el.textContent.trim())`,
  );
}

function draftState(ui: Ui) {
  return ui.view<{ draft: string; references: string[] }>(`({
    draft: d.querySelector('#prompt')?.value ?? '',
    references: [...d.querySelectorAll('#references [data-kind="file"]')].map(el => el.dataset.path)
  })`);
}

async function expectDraft(ui: Ui, draft: string, references: string[]) {
  await until("草稿和引用与预期一致", async () => {
    const actual = await draftState(ui);
    return (
      actual.draft === draft && JSON.stringify(actual.references) === JSON.stringify(references)
    );
  });
}

approvalScenario(
  "E2E-17",
  "句中选择文本引用，发送后审阅并批准文件编辑",
  async ({ ui, desktop, directory, artifacts, step }) => {
    const beforeCaret = "E2E 修改文件 ";
    const afterCaret = " 并核对";
    const question = beforeCaret + afterCaret;
    const savedLine = "引用选中后保存的中文内容";
    const saved = `${originalText}\n${savedLine}\n`;
    const target = join(desktop.workspace, "fixture.txt");
    await writeFile(join(desktop.workspace, removedFile), removedText);

    await step("在句中搜索并用键盘选中 fixture.txt", async () => {
      await ui.replaceDraft(question);
      for (let i = 0; i < afterCaret.length; i++) await ui.arrowLeft();
      await ui.type("@FiXtUrE");
      const paths = await until("显示两个文件候选", async () => {
        const items = await fileOptions(ui);
        return items.length === 2 ? items : undefined;
      });
      expect(paths).toEqual(expect.arrayContaining(["fixture.txt", removedFile]));
      const highlighted = () =>
        ui.view<string>(`d.querySelector('${options}[aria-selected="true"]')?.textContent.trim()`);
      await ui.arrowDown();
      await until("方向键选中下一项", async () => (await highlighted()) === paths[1]);
      await ui.arrowUp();
      await until("方向键返回第一项", async () => (await highlighted()) === paths[0]);
      if (paths[0] !== "fixture.txt") await ui.arrowDown();
      await ui.enter();
      await expectDraft(ui, question, ["fixture.txt"]);
      expect(await ui.view(`d.activeElement?.id`)).toBe("prompt");
      expect(await ui.view(`d.querySelector('#prompt').selectionStart`)).toBe(beforeCaret.length);
      expect(desktop.model.requests).toEqual([]);
    });

    await step("关闭候选后用鼠标选择另一文件，再移除引用", async () => {
      await ui.replaceDraft(`${question} @fixture2`);
      await until("显示匹配项", async () => (await fileOptions(ui)).includes(removedFile));
      await ui.escape();
      await until(
        "Esc 关闭候选",
        async () => !(await ui.view(`d.querySelector('#file-candidates')?.checkVisibility()`)),
      );
      await ui.type(".txt");
      await ui.click(options, removedFile);
      await expectDraft(ui, `${question} `, ["fixture.txt", removedFile]);
      await ui.click(`button[aria-label="移除引用 ${removedFile}"]`);
      await expectDraft(ui, `${question} `, ["fixture.txt"]);
      expect(desktop.model.requests).toEqual([]);
      artifacts.push(await desktop.screenshot(directory, "引用已选.png"));
      await writeFile(target, saved);
    });

    await step("发送问题，核对真实模型只收到保留引用及最新正文", async () => {
      await ui.click("#send");
      const request = await until("模型收到提问", () =>
        desktop.model.requests.find(({ role }) => role === "user"),
      );
      expect(request.text).toContain(question);
      expect(request.text).toContain(JSON.stringify("fixture.txt"));
      expect(request.text).toContain(saved);
      expect(request.text).not.toContain(removedFile);
      expect(request.text).not.toContain(removedText);
      expect(request.text).not.toContain(desktop.workspace);
      await writeFile(
        join(directory, "model-request.json"),
        `${JSON.stringify(request, null, 2)}\n`,
      );
      artifacts.push("model-request.json");
      await expectDraft(ui, "", []);
      expect(await ui.lastPromptResult()).toEqual({ accepted: true });
    });

    await step("打开 Diff，批准后才把拟写内容落盘", async () => {
      await ui.click("#write-preview");
      const after = `${editedText}\n${savedLine}`;
      await until("Diff 与已发送版本一致", async () => {
        const diff = await ui.readDiff();
        return diff?.before === saved.trimEnd() && diff.after === after;
      });
      expect(await readFile(target, "utf8")).toBe(saved);
      artifacts.push(await desktop.screenshot(directory, "diff.png"));
      await ui.click("#write-allow");
      await until(
        "批准后文件与 Diff 一致",
        async () => (await readFile(target, "utf8")) === `${after}\n`,
      );
      await ui.waitForModel();
    });
  },
);

scenario(
  "E2E-18",
  "多根工作区只引用 Pi 根目录，读盘失败后能重开侧栏并重试",
  async ({ ui, desktop, directory, artifacts, step }) => {
    const path = "shared.txt";
    const file = join(desktop.workspace, path);
    const question = "E2E 核对文件引用 ";
    const restored = "重新创建的工作区文件\n";

    await step("多根工作区只列出 Pi 根目录中的同名文件", async () => {
      await ui.replaceDraft(`${question}@shared`);
      await until("显示同名文件候选", async () => (await fileOptions(ui)).length > 0);
      expect(await fileOptions(ui)).toEqual([path]);
      await ui.click(options, path);
      await expectDraft(ui, question, [path]);
    });

    await step("删除已选文件后提交，收到错误且保留草稿和引用", async () => {
      await unlink(file);
      await ui.click("#send");
      await until("引用失败回执", async () => (await ui.lastPromptResult())?.accepted === false);
      await until("出错的相对路径显示在输入区", () =>
        ui.view<boolean>(
          `d.querySelector('#prompt-error')?.textContent.includes(${JSON.stringify(path)})`,
        ),
      );
      await expectDraft(ui, question, [path]);
      expect(desktop.model.requests).toEqual([]);
      artifacts.push(await desktop.screenshot(directory, "引用失败.png"));
    });

    await step("重开侧栏后恢复同一份草稿与引用，补回文件并重试", async () => {
      await ui.hideSidebar();
      await ui.openSidebar();
      await expectDraft(ui, question, [path]);
      await writeFile(file, restored);
      await ui.click("#send");
      const request = await until("模型收到重试的提问", () =>
        desktop.model.requests.find(({ role }) => role === "user"),
      );
      expect(request.text).toContain(JSON.stringify(path));
      expect(request.text).toContain(restored);
      expect(request.text).not.toContain("另一个根目录的文件");
      await expectDraft(ui, "", []);
      await ui.waitForModel();
      await writeFile(
        join(directory, "model-request.json"),
        `${JSON.stringify(request, null, 2)}\n`,
      );
      artifacts.push("model-request.json");
    });

    await step("整窗重载后保留文字，旧宿主的引用失效", async () => {
      await ui.replaceDraft(`${question}@shared`);
      await ui.click(options, path);
      await expectDraft(ui, question, [path]);
      await ui.reloadWindow();
      await ui.openSidebar();
      await expectDraft(ui, question, []);
    });
  },
  {
    desktop: () => ({
      additionalFolders: ["other"],
      async prepare({ workspace }) {
        await Promise.all([
          writeFile(join(workspace, "shared.txt"), "Pi 根目录的文件\n"),
          writeFile(join(workspace, "..", "other", "shared.txt"), "另一个根目录的文件\n"),
        ]);
      },
    }),
  },
);
