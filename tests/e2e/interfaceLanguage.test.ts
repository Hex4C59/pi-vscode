// 桌面回归：在设置切换语言并核对权限菜单、草稿和重载。
import { expect } from "vitest";
import { until } from "./cdp";
import { approvalScenario } from "./scenario";

approvalScenario(
  "E2E-40",
  "在设置切换界面语言并保留草稿",
  async ({ ui, desktop, directory, artifacts }) => {
    const draft = "继续处理 README";
    const session = await ui.session();
    const select = async (value: string) => {
      await ui.openSettings();
      expect(await ui.view("!!d.querySelector('#interface-language')")).toBe(true);
      await ui.view(`(() => {
      const el = d.querySelector('#interface-language');
      el.value = ${JSON.stringify(value)};
      el.dispatchEvent(new d.defaultView.Event('change', {bubbles:true}));
      return true;
    })()`);
      await until("界面语言已切换", () =>
        ui.view(`d.documentElement.lang === ${JSON.stringify(value)}`),
      );
      await ui.backToChat();
    };
    await ui.replaceDraft(draft);
    await select("en");
    await ui.click("#permission-mode");
    await until("Pi 返回权限菜单", () =>
      ui.view(
        "d.querySelector('#permission-menu:popover-open')?.textContent.includes('review-next')",
      ),
    );
    expect(await ui.view("d.querySelector('#prompt').value")).toBe(draft);
    artifacts.push(
      await desktop.screenshot(directory, "english-permissions.png", await ui.sidebarBounds()),
    );
    await ui.escape();
    expect((await ui.session()).id).toBe(session.id);
    await ui.reloadWindow();
    await ui.openSidebar();
    expect(await ui.view("d.documentElement.lang")).toBe("en");
    await select("zh-CN");
    expect(
      await ui.view("d.querySelector('#permission-mode').getAttribute('aria-label')"),
    ).toContain("工具权限，ask");
  },
);
