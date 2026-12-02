// 审批桌面用例：从侧栏操作真实 Pi，核对 VS Code Diff 和磁盘结果。
import { readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "vitest";
import { editedText, originalText, writtenText } from "../fixtures/fake-model-server";
import { until } from "./cdp";
import { approvalScenario } from "./scenario";
import type { workbench } from "./workbench";

type Ui = ReturnType<typeof workbench>;

async function send(ui: Ui, text: string) {
  await until("侧栏可以发送下一条消息", () => ui.view(`!d.querySelector('#prompt')?.disabled`));
  await ui.replaceDraft(text);
  await ui.enter();
}

function approval(ui: Ui, previous?: string) {
  return until("等待当前写入审批", () =>
    ui.view<string | undefined>(`(() => {
      const id = d.querySelector('#interaction')?.dataset.approvalId;
      return id && id !== ${JSON.stringify(previous ?? "")} ? id : undefined;
    })()`),
  );
}

async function checkDiff(ui: Ui, before: string, after: string) {
  await ui.click("#write-preview");
  await until("VS Code Diff 显示本次拟写内容", async () => {
    const diff = await ui.readDiff();
    return diff?.before === before && diff.after === after;
  });
}

async function settled(ui: Ui, status: "done" | "error") {
  await until("工具已结算，侧栏可继续提问", () =>
    ui.view(`!d.querySelector('#interaction') && !d.querySelector('#prompt')?.disabled &&
      [...d.querySelectorAll('.tool [data-status]')].at(-1)?.dataset.status === '${status}'`),
  );
}

approvalScenario(
  "E2E-14",
  "write 审批拒绝覆盖和新建，允许后按预览创建",
  async ({ ui, desktop, step }) => {
    const target = join(desktop.workspace, "fixture.txt");
    const parent = join(desktop.workspace, "created");
    const created = join(parent, "result.txt");
    await step("拒绝覆盖后保留原文件", async () => {
      await send(ui, "E2E 写入文件 覆盖");
      await approval(ui);
      await checkDiff(ui, originalText, writtenText);
      expect(await readFile(target, "utf8")).toBe(`${originalText}\n`);
      await ui.click("#write-deny");
      await settled(ui, "error");
      await ui.click(".tool summary");
      expect(await ui.view(`d.querySelector('.tool[open] pre:last-child')?.textContent`)).toContain(
        "拒绝",
      );
      expect(await readFile(target, "utf8")).toBe(`${originalText}\n`);
    });
    await step("拒绝新建后目标与父目录仍不存在", async () => {
      await send(ui, "E2E 写入文件 新建后拒绝");
      await approval(ui);
      await checkDiff(ui, "", writtenText);
      await expect(stat(parent)).rejects.toMatchObject({ code: "ENOENT" });
      await ui.click("#write-deny");
      await settled(ui, "error");
      await expect(stat(parent)).rejects.toMatchObject({ code: "ENOENT" });
    });
    await step("允许新建后文件与预览一致", async () => {
      await send(ui, "E2E 写入文件 新建后批准");
      await approval(ui);
      await checkDiff(ui, "", writtenText);
      await expect(stat(created)).rejects.toMatchObject({ code: "ENOENT" });
      await ui.click("#write-allow");
      await settled(ui, "done");
      expect(await readFile(created, "utf8")).toBe(`${writtenText}\n`);
    });
  },
);

approvalScenario(
  "E2E-15",
  "重开侧栏恢复审批，外部修改后必须重新批准",
  async ({ ui, desktop, step }) => {
    const target = join(desktop.workspace, "fixture.txt");
    await step("重开侧栏仍可打开同一份待答预览", async () => {
      await send(ui, "E2E 修改文件");
      const first = await approval(ui);
      await ui.hideSidebar();
      // 待审批时不能新建会话，只等页面重新显示同一条请求。
      await ui.attachSidebar();
      expect(await approval(ui)).toBe(first);
      await checkDiff(ui, originalText, editedText);
    });
    await step("旧批准保留外部修改并生成新的 Diff", async () => {
      const first = await approval(ui);
      const external = `${originalText}\nadded externally`;
      await writeFile(target, `${external}\n`);
      await ui.click("#write-allow");
      await approval(ui, first);
      expect(await ui.view(`d.querySelector('#interaction')?.textContent`)).toContain("文件已变化");
      expect(await readFile(target, "utf8")).toBe(`${external}\n`);
      await checkDiff(ui, external, `${editedText}\nadded externally`);
      await ui.click("#write-allow");
      await settled(ui, "done");
      expect(await readFile(target, "utf8")).toBe(`${editedText}\nadded externally\n`);
    });
    await step("原编辑匹配消失时保留外部内容并结束工具", async () => {
      await writeFile(target, `${originalText}\n`);
      await send(ui, "E2E 修改文件 匹配失效");
      await approval(ui);
      await writeFile(target, "the match was removed\n");
      await ui.click("#write-allow");
      await settled(ui, "error");
      expect(await readFile(target, "utf8")).toBe("the match was removed\n");
    });
  },
);

approvalScenario("E2E-16", "停止等待审批时保留文件并可继续提问", async ({ ui, desktop, step }) => {
  await step("审批等待期间停止本轮", async () => {
    await send(ui, "E2E 修改文件");
    await approval(ui);
    await ui.click("#stop");
    await until("审批关闭并提示已停止", () =>
      ui.view(
        `!d.querySelector('#interaction') && [...d.querySelectorAll('.notice')].some(el => el.textContent === '已停止。')`,
      ),
    );
    expect(await readFile(join(desktop.workspace, "fixture.txt"), "utf8")).toBe(
      `${originalText}\n`,
    );
  });
  await step("下一轮正常收到回复", async () => {
    await send(ui, "E2E 下一轮");
    await until("下一轮回复出现", () => ui.view(`!!d.querySelector('.assistant strong')`));
  });
});
