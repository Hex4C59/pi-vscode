// 选区桌面用例：验证未保存快照、行号跳转和混合引用重试。
import { readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "vitest";
import { until } from "./cdp";
import { scenario } from "./scenario";

const source = "selected.txt";
const file = "context.txt";
const foreign = "foreign.txt";
const saved = "before\nsaved first\nsaved second\nafter\n";
const snapshot = "unsaved first\nunsaved second\n";
const later = "changed first\nchanged second\n";
const label = `${source}:2-3`;
const question = "E2E 核对混合引用 ";
const fileOption = "#file-candidates [role=option]";

scenario(
  "E2E-19",
  "用未保存选区和 @ 文件提问，跳转、失败后恢复并重试",
  async ({ ui, desktop, directory, artifacts, step }) => {
    const expectDraft = async (text: string, labels: string[]) => {
      await until("草稿与混合引用一致", () =>
        ui.view<boolean>(`d.querySelector('#prompt').value === ${JSON.stringify(text)} &&
          JSON.stringify([...d.querySelectorAll('#references li')].map(el => el.firstElementChild.textContent)) === ${JSON.stringify(JSON.stringify(labels))}`),
      );
    };
    const expectEditor = async (position: string) => {
      await until(`回到 ${source} 的 ${position}`, async () => {
        const editor = await ui.editorSelection();
        return editor.name === source && editor.position.includes(position);
      });
    };

    await step("添加未保存的多行选区，草稿原文保留", async () => {
      await ui.replaceDraft(question);
      await ui.openEditorFile(source, 2);
      await ui.selectEditorLines(2, "down");
      await ui.typeInEditor(snapshot);
      await expectEditor("Ln 4, Col 1");
      await ui.selectEditorLines(2, "up");
      await ui.chooseContextTool("#attach");
      await expectDraft(question, [label]);
      expect(await readFile(join(desktop.workspace, source), "utf8")).toBe(saved);
      expect(desktop.model.requests).toEqual([]);
    });

    await step("拒绝其他根的选区，再从引用跳转并移除第二份快照", async () => {
      const notifications = await ui.recordNotifications();
      await ui.openEditorFile(foreign);
      await ui.selectEditorLines(1, "down");
      await ui.chooseContextTool("#attach");
      await until("提示选区须在 Pi 工作区中", async () =>
        (await notifications.read()).some(({ message }) => message.includes("Pi 使用的工作区")),
      );
      await notifications.stop();
      await expectDraft(question, [label]);

      await ui.click('#references [data-kind="selection"] button', label);
      await expectEditor(`Ln 4, Col 1 (${snapshot.length} selected)`);
      artifacts.push(await desktop.screenshot(directory, "selection-jump.png"));
      await ui.typeInEditor(later);
      await expectEditor("Ln 4, Col 1");
      await ui.selectEditorLines(2, "up");
      await ui.chooseContextTool("#attach");
      await expectDraft(question, [label, label]);
      await ui.click(`#references li:last-child button[aria-label="移除引用 ${label}"]`);
      await expectDraft(question, [label]);
    });

    await step("加入 @ 文件后模拟读盘失败，保留两种引用", async () => {
      await ui.replaceDraft(`${question}@context`);
      await ui.click(fileOption, file);
      await expectDraft(question, [label, file]);
      await unlink(join(desktop.workspace, file));
      await ui.click("#send");
      await until("文件错误显示在草稿旁", () =>
        ui.view(`d.querySelector('#prompt-error')?.textContent.includes(${JSON.stringify(file)})`),
      );
      await expectDraft(question, [label, file]);
      expect(desktop.model.requests).toEqual([]);
      artifacts.push(await desktop.screenshot(directory, "mixed-failure.png"));
    });

    await step("重开侧栏后发送选区快照和重新创建的文件", async () => {
      await ui.hideSidebar();
      await ui.openSidebar();
      await expectDraft(question, [label, file]);
      const latest = "当前磁盘上的上下文\n";
      await writeFile(join(desktop.workspace, file), latest);
      await ui.click("#send");
      const request = await until("模型收到混合引用", () =>
        desktop.model.requests.find(({ role }) => role === "user"),
      );
      expect(request.text.startsWith(question)).toBe(true);
      expect(request.text).toContain(snapshot);
      expect(request.text).toContain(latest);
      expect(request.text.indexOf(JSON.stringify(label))).toBeGreaterThan(question.length);
      expect(request.text.indexOf(JSON.stringify(file))).toBeGreaterThan(
        request.text.indexOf(JSON.stringify(label)),
      );
      for (const excluded of [later, "\nsaved first\n", "旧磁盘内容", desktop.workspace]) {
        expect(request.text).not.toContain(excluded);
      }
      expect(await readFile(join(desktop.workspace, source), "utf8")).toBe(saved);
      await expectDraft("", []);
      await ui.waitForModel();
      await writeFile(
        join(directory, "model-request.json"),
        `${JSON.stringify(request, null, 2)}\n`,
      );
      artifacts.push("model-request.json");
    });

    await step("重载窗口后保留草稿文字并清除旧引用", async () => {
      await ui.openEditorFile(source, 2);
      await ui.selectEditorLines(2, "down");
      await ui.chooseContextTool("#attach");
      await expectDraft("", [label]);
      await ui.replaceDraft(`${question}@context`);
      await ui.click(fileOption, file);
      await expectDraft(question, [label, file]);
      await ui.reloadWindow();
      await ui.openSidebar();
      await expectDraft(question, []);
    });
  },
  {
    desktop: () => ({
      additionalFolders: ["other"],
      async prepare({ workspace }) {
        await Promise.all([
          writeFile(join(workspace, source), saved),
          writeFile(join(workspace, file), "旧磁盘内容\n"),
          writeFile(join(workspace, "..", "other", foreign), "other root\n"),
        ]);
      },
    }),
  },
);
