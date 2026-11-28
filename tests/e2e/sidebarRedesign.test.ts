// 桌面回归：拖动真实辅助侧栏，核对深浅主题下的输入区、菜单和会话截图。
import { expect } from "vitest";
import { finalText } from "../fixtures/fake-model-server";
import { until } from "./cdp";
import { scenario } from "./scenario";

scenario(
  "E2E-30",
  "深浅主题下的窄侧栏布局和输入操作",
  async ({ ui, desktop, directory, artifacts, step }) => {
    const inside = (selector: string) =>
      ui.view<boolean>(`(() => {
    const el = d.querySelector(${JSON.stringify(selector)});
    if (!el?.checkVisibility({visibilityProperty: true})) return false;
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && box.left >= 0 && box.top >= 0 &&
      box.right <= d.defaultView.innerWidth + 1 && box.bottom <= d.defaultView.innerHeight + 1;
  })()`);
    const expectComposer = async () => {
      for (const selector of ["#composer", "#prompt", "#send"])
        expect(await inside(selector), selector).toBe(true);
      expect(await ui.view(`d.querySelector('#workspace') === null`)).toBe(true);
      expect(
        await ui.view<number>(
          `d.defaultView.innerHeight - d.querySelector('#composer').getBoundingClientRect().bottom`,
        ),
      ).toBeLessThanOrEqual(8);
      expect(
        await ui.view<number>(`d.documentElement.scrollWidth - d.defaultView.innerWidth`),
      ).toBeLessThanOrEqual(1);
      expect(
        await ui.view(`(() => {
          const root = d.querySelector('#root');
          return [d.documentElement, d.body, root].map((el) =>
            d.defaultView.getComputedStyle(el).overflowY
          );
        })()`),
      ).toEqual(["hidden", "hidden", "hidden"]);
    };
    const capture = async (name: string) => {
      artifacts.push(await desktop.screenshot(directory, `${name}-desktop.png`));
      artifacts.push(
        await desktop.screenshot(directory, `${name}-sidebar.png`, await ui.sidebarBounds()),
      );
    };
    const menuItems = ["#attach", "#attach-image", "#attach-diagnostic", "#command"];
    for (const [theme, slug] of [
      ["Dark Modern", "dark"],
      ["Light Modern", "light"],
    ] as const) {
      await step(`切换到 ${theme} 并打开空会话`, async () => {
        await ui.setColorTheme(theme);
        if (slug === "light") await ui.click("#new-session");
        await until("空会话可见", () => inside("#empty"));
      });
      for (const width of [280, 320, 400]) {
        await step(`${theme} 实际 ${width}px 侧栏展示空态和底部输入区`, async () => {
          await ui.resizeSidebar(width);
          expect(await inside("#empty")).toBe(true);
          await capture(`${slug}-${width}-empty`);
          await expectComposer();
        });
      }
      await step(`${theme} 在 280px 侧栏展开菜单并用 Escape 关闭`, async () => {
        await ui.resizeSidebar(280);
        expect(await inside("#context-toggle"), "附加工具菜单入口").toBe(true);
        for (const selector of menuItems) expect(await inside(selector), selector).toBe(false);
        await ui.click("#context-toggle");
        for (const selector of menuItems) expect(await inside(selector), selector).toBe(true);
        await capture(`${slug}-280-menu`);
        await ui.escape();
        await until("Escape 收起菜单", async () => !(await inside("#command")));
        expect(await ui.view("d.activeElement.id")).toBe("context-toggle");
        await ui.enter();
        await until("Enter 重新展开菜单", () => inside("#command"));
        await ui.escape();
        await until("Escape 再次收起菜单", async () => !(await inside("#command")));
      });
      await step(`${theme} 设置往返后发送并收到回复`, async () => {
        await ui.resizeSidebar(320);
        await ui.openSettings();
        expect(await inside("#settings-model-select")).toBe(true);
        await capture(`${slug}-320-settings`);
        await ui.backToChat();
        const question = "请总结当前工作区的任务。";
        await ui.replaceDraft(question);
        await ui.click("#send");
        await until("消息与回复出现在记录区", () =>
          ui.view(
            `d.querySelector('.user')?.textContent.includes(${JSON.stringify(question)}) && d.querySelector('.assistant strong')?.textContent === ${JSON.stringify(finalText)}`,
          ),
        );
        await ui.waitForModel();
        expect(await inside("#empty")).toBe(false);
        await expectComposer();
        await capture(`${slug}-320-sent`);
      });
    }
    await step("280px 长会话滚回首条记录时输入区仍固定在底部", async () => {
      await ui.resizeSidebar(280);
      await ui.replaceDraft(
        Array.from({ length: 60 }, (_, i) => `第 ${i + 1} 项工作记录`).join("\n"),
      );
      await ui.click("#send");
      await until("长会话收到回复", () =>
        ui.view("d.querySelectorAll('.assistant strong').length === 2"),
      );
      await ui.waitForModel();
      const measure = () =>
        ui.view<number>("d.querySelector('#composer').getBoundingClientRect().bottom");
      const before = await measure();
      expect(
        await ui.view(
          `(() => { const log = d.querySelector('#conversation'); log.scrollTop = log.scrollHeight; return log.scrollTop; })()`,
        ),
      ).toBeGreaterThan(0);
      await ui.view(`d.querySelector('#conversation').scrollTop = 0`);
      expect(await measure()).toBe(before);
      await expectComposer();
    });
  },
);
