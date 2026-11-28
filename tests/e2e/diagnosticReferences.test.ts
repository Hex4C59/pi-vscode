// 诊断桌面用例：用真实 TypeScript 错误核对预览、文件重试和移除后的模型请求。
import { readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "vitest";
import { until } from "./cdp";
import { scenario } from "./scenario";

const source = "diagnostic.ts";
const saved = "// saved TypeScript\n\n";
const snapshot = 'export const quantity: number = "unsaved";';
const message = "Type 'string' is not assignable to type 'number'.";
const file = "context.txt";
const oldText = "original context\n";
const latest = "recreated context\n";
const question = "为什么这里类型不匹配？";
const label = `${source}:2 · 错误`;
const details = '#references [data-kind="diagnostic"] details';

scenario(
  "E2E-28",
  "预览未保存的 TypeScript 错误，与文件一起重试并验证移除后的请求",
  async ({ ui, desktop, directory, artifacts, step }) => {
    const filePath = join(desktop.workspace, file);
    const expectDraft = async (text: string, labels: string[]) => {
      await until("草稿原文与引用标签顺序一致", async () => {
        const draft = await ui.view<{ text: string; labels: string[] }>(`({
          text: d.querySelector('#prompt').value,
          labels: [...d.querySelectorAll('#references li')].map(el => el.querySelector('summary, .reference-label').textContent)
        })`);
        return draft.text === text && JSON.stringify(draft.labels) === JSON.stringify(labels);
      });
    };
    const expectPreview = async () => {
      const preview = await ui.view<{ message: string; code: string }>(`(() => {
        const preview = d.querySelector('${details}[open]');
        return { message: preview?.querySelector('.diagnostic-message')?.innerText,
          code: preview?.querySelector('code')?.innerText };
      })()`);
      expect(preview).toEqual({ message, code: snapshot });
    };
    const addFile = async () => {
      await ui.replaceDraft(`${question} @context`);
      await ui.click('#file-candidates [role="option"]', file);
    };

    await step("在未保存的 TypeScript 文件中制造第 2 行类型错误", async () => {
      await ui.replaceDraft(question);
      await ui.openEditorFile(source, 2);
      await ui.typeInEditor(snapshot);
      await until("TypeScript 在编辑器标出错误", ui.hasEditorError, 30_000);
      expect(await readFile(join(desktop.workspace, source), "utf8")).toBe(saved);
    });

    await step("引用单条诊断，展开查看完整消息和未保存代码", async () => {
      await ui.chooseContextTool("#attach-diagnostic");
      await expectDraft(question, [label]);
      await ui.click(`${details} summary`, label);
      await expectPreview();
      artifacts.push(await desktop.screenshot(directory, "diagnostic-preview.png"));
    });

    await step("修复编辑器错误后预览仍显示原快照，添加文件并触发读盘失败", async () => {
      await ui.focusEditorLine(source, 2);
      await ui.typeInEditor("// ");
      await until("修复后红色标记消失", async () => !(await ui.hasEditorError()));
      await expectPreview();
      await addFile();
      await expectDraft(`${question} `, [label, file]);
      await unlink(filePath);
      await ui.click("#send");
      await until("文件读取失败并指出路径", () =>
        ui.view<boolean>(`d.querySelector('#prompt-error')?.innerText.includes('${file}')`),
      );
      await expectDraft(`${question} `, [label, file]);
      expect(desktop.model.requests).toEqual([]);
      artifacts.push(await desktop.screenshot(directory, "diagnostic-retry.png"));
    });

    await step("重建文件后重试，模型按顺序收到诊断快照和最新文件正文", async () => {
      await writeFile(filePath, latest);
      await ui.click("#send");
      const request = await until("模型收到诊断和文件", () => desktop.model.requests[0]);
      expect(request.role).toBe("user");
      expect(request.text.trimStart().startsWith(question)).toBe(true);
      const tokens = [`${source}:2 · Error`, message, snapshot, file, latest];
      let end = question.length;
      for (const token of tokens) {
        const at = request.text.indexOf(token);
        expect(at, token).toBeGreaterThanOrEqual(end);
        end = at + token.length;
      }
      for (const excluded of [desktop.workspace, `// ${snapshot}`, oldText]) {
        expect(request.text).not.toContain(excluded);
      }
      await expectDraft("", []);
      await ui.waitForModel();
    });

    await step("再次添加后只移除诊断，下一次请求保留问题和文件", async () => {
      await addFile();
      await ui.focusEditorLine(source, 2);
      await ui.typeInEditor(`${snapshot}\n`);
      await until("TypeScript 再次标出错误", ui.hasEditorError);
      await ui.focusEditorLine(source, 2);
      await ui.chooseContextTool("#attach-diagnostic");
      await expectDraft(`${question} `, [file, label]);
      await ui.click(`button[aria-label="移除引用 ${label}"]`);
      await expectDraft(`${question} `, [file]);
      await ui.click("#send");
      const request = await until("模型收到移除诊断后的请求", () => desktop.model.requests[1]);
      expect(request.role).toBe("user");
      expect(request.text).toContain(question);
      expect(request.text).toContain(file);
      expect(request.text).toContain(latest);
      for (const excluded of [source, "Error", message, snapshot]) {
        expect(request.text).not.toContain(excluded);
      }
      await expectDraft("", []);
      await ui.waitForModel();
      expect(desktop.model.requests).toHaveLength(2);
      await writeFile(
        join(directory, "model-request.json"),
        JSON.stringify(desktop.model.requests, null, 2),
      );
      artifacts.push("model-request.json");
    });
  },
  {
    desktop: () => ({
      async prepare({ workspace }) {
        await Promise.all([
          writeFile(join(workspace, source), saved),
          writeFile(join(workspace, file), oldText),
        ]);
      },
    }),
  },
);
