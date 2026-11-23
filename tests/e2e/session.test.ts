// 桌面用例：窗口重载后的会话恢复、空会话身份和原文件缺失说明。
import { readFile, rm } from "node:fs/promises";
import { expect } from "vitest";
import { finalText } from "../fixtures/fake-model-server";
import { until } from "./cdp";
import { listPiSessions, sessionFiles } from "./piSessions";
import { scenario } from "./scenario";

type Ui = Parameters<Parameters<typeof scenario>[2]>[0]["ui"];

async function sendPrompt(ui: Ui, text: string) {
  const before = await ui.view<number>(`d.querySelectorAll('.assistant').length`);
  await ui.click("#prompt");
  await ui.type(text);
  await ui.enter();
  await until("提问进入记录", () =>
    ui.view(`d.querySelector('#entries')?.textContent.includes(${JSON.stringify(text)})`),
  );
  await until("回复结束并回到空闲", () =>
    ui.view(
      `d.querySelectorAll('.assistant').length > ${before} && !d.querySelector('#model')?.disabled && d.querySelector('.assistant')?.textContent.includes(${JSON.stringify(finalText)})`,
    ),
  );
}

async function sessionId(ui: Ui) {
  await until("侧栏显示会话标识", async () => Boolean((await ui.session()).id));
  return (await ui.session()).id;
}

scenario("E2E-04", "窗口重载恢复当前会话与空会话身份", async ({ ui, desktop, step }) => {
  let firstId = "";
  let firstPath = "";
  let firstCount = 0;

  await step("发送提问并记录当前会话文件", async () => {
    await sendPrompt(ui, "E2E 持久会话");
    firstId = await sessionId(ui);
    const sessions = await listPiSessions(desktop);
    const current = sessions.find((session) => session.id === firstId);
    expect(current, JSON.stringify(sessions)).toBeTruthy();
    firstPath = current!.path;
    firstCount = (await sessionFiles(desktop)).length;
  });

  await step("重载窗口并确认同一文件和同一历史", async () => {
    await ui.reloadWindow();
    await ui.openSidebar();
    await until("重载后仍显示同一会话", async () => (await ui.session()).id === firstId);
    expect(await ui.view(`d.querySelector('#entries')?.textContent`)).toContain("E2E 持久会话");
    expect(await ui.view(`d.querySelector('#entries')?.textContent`)).toContain(finalText);
    const sessions = await listPiSessions(desktop);
    expect(sessions.find((session) => session.id === firstId)?.path).toBe(firstPath);
    expect(await sessionFiles(desktop)).toHaveLength(firstCount);
  });

  await step("重载后继续写入同一会话文件", async () => {
    await sendPrompt(ui, "E2E 重载之后");
    const sessions = await listPiSessions(desktop);
    expect(sessions.find((session) => session.id === firstId)?.path).toBe(firstPath);
    expect(await readFile(firstPath, "utf8")).toContain("E2E 重载之后");
  });

  await step("新建空会话后重载仍保持自己的身份", async () => {
    const beforeNew = await ui.session();
    await ui.click("#new-session");
    await until("新建后会话 ID 改变且历史为空", async () => {
      const current = await ui.session();
      return (
        current.id !== beforeNew.id &&
        (await ui.view(`d.querySelector('#entries')?.children.length === 0`))
      );
    });
    const emptyId = await sessionId(ui);
    expect(emptyId).not.toBe(firstId);

    await ui.reloadWindow();
    await ui.openSidebar();
    await until("空会话重载后仍是同一 ID", async () => (await ui.session()).id === emptyId);
    expect(await ui.view(`d.querySelector('#entries')?.children.length === 0`)).toBe(true);

    await sendPrompt(ui, "E2E 空会话之后");
    const sessions = await listPiSessions(desktop);
    const empty = sessions.find((session) => session.id === emptyId);
    expect(empty, JSON.stringify(sessions)).toBeTruthy();
    expect(empty!.path).not.toBe(firstPath);
    expect(await readFile(empty!.path, "utf8")).toContain("E2E 空会话之后");
  });
});

scenario("E2E-11", "原会话文件缺失时接续最近会话并给出说明", async ({ ui, desktop, step }) => {
  let removedPath = "";
  let notices: Awaited<ReturnType<Ui["recordNotifications"]>> | undefined;

  await step("发送提问并删除当前会话文件", async () => {
    await sendPrompt(ui, "E2E 文件将删除");
    const id = await sessionId(ui);
    const sessions = await listPiSessions(desktop);
    const current = sessions.find((session) => session.id === id);
    expect(current, JSON.stringify(sessions)).toBeTruthy();
    removedPath = current!.path;
    notices = await ui.recordNotifications();
    await rm(removedPath);
  });

  await step("重载后说明原会话不可用并继续提问", async () => {
    await ui.reloadWindow();
    await ui.openSidebar();
    const id = await sessionId(ui);
    await until("显示原会话不可用的说明", () =>
      ui.view(`d.querySelector('#entries')?.textContent.includes('原会话文件不可用')`),
    );
    await sendPrompt(ui, "E2E 文件缺失之后");
    const sessions = await listPiSessions(desktop);
    const current = sessions.find((session) => session.id === id);
    expect(current, JSON.stringify(sessions)).toBeTruthy();
    expect(current!.path).not.toBe(removedPath);
    expect(await readFile(current!.path, "utf8")).toContain("E2E 文件缺失之后");
    const added = await notices!.stop();
    expect(added.filter((notification) => notification.severity === "error")).toEqual([]);
  });
});
