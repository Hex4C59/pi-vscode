// 审批卡桌面用例：在窄侧栏审阅长命令，检查每个动作返回给 Pi 的值。
import { copyFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "vitest";
import { until } from "./cdp";
import { scenario } from "./scenario";

scenario(
  "APPROVAL-CARD",
  "审阅沙盒命令并允许、拒绝或取消",
  async ({ ui, desktop, artifacts, directory }) => {
    await ui.resizeSidebar(320);
    for (const [button, value] of [
      ["primary", "Allow once"],
      ["secondary", "Deny"],
      ["cancel", "undefined"],
    ]) {
      await ui.replaceDraft("/fixture-sandbox-approval");
      await ui.click("#send");
      await until("Pi 发出审批请求", () => ui.view("!!d.querySelector('.approval-toggle')"));
      expect(
        await ui.view(`(() => {
      const card = d.querySelector('.approval-card');
      const command = card.querySelector('pre');
      return card.querySelector('#approval-details').hidden && command.scrollHeight > command.clientHeight && card.scrollWidth <= card.clientWidth;
    })()`),
      ).toBe(true);
      if (button === "primary") {
        const footerAligned = () =>
          ui.view(`(() => {
          const card = d.querySelector('.approval-card');
          const deny = card.querySelector('.approval-secondary').getBoundingClientRect();
          const allow = card.querySelector('.approval-primary').getBoundingClientRect();
          const toggle = card.querySelector('.approval-toggle').getBoundingClientRect();
          const code = card.querySelector('pre code');
          return deny.right <= allow.left && deny.bottom >= allow.top && deny.top <= allow.bottom &&
            Math.abs(allow.right - toggle.left) <= 1 && d.defaultView.getComputedStyle(code).backgroundColor === 'rgba(0, 0, 0, 0)';
        })()`);
        expect(await footerAligned()).toBe(true);
        artifacts.push(
          await desktop.screenshot(directory, "approval.png", await ui.sidebarBounds()),
        );
        await ui.resizeSidebar(720);
        expect(await footerAligned()).toBe(true);
        artifacts.push(
          await desktop.screenshot(directory, "approval-wide.png", await ui.sidebarBounds()),
        );
        await ui.resizeSidebar(320);
        await ui.setColorTheme("Light Modern");
        artifacts.push(
          await desktop.screenshot(directory, "approval-light.png", await ui.sidebarBounds()),
        );
        await ui.click(".approval-toggle");
        expect(await ui.view("!d.querySelector('#approval-details').hidden")).toBe(true);
        await ui.click(".approval-toggle");
      }
      if (button === "cancel") await ui.click(".approval-toggle");
      if (button === "secondary") {
        await ui.click(".approval-command");
        await ui.escape();
      } else await ui.click(".approval-" + button);
      await until("插件收到对应答复", () =>
        ui.view(
          `!d.querySelector('.approval-card') && [...d.querySelectorAll('.entry.notice')].some(el => el.textContent.includes(${JSON.stringify("Sandbox result: " + value)}))`,
        ),
      );
    }
  },
  {
    desktop: () => ({
      prepare: async ({ agentDir }) => {
        const dir = join(agentDir, "extensions");
        await mkdir(dir, { recursive: true });
        await copyFile("tests/fixtures/sandboxApproval.ts", join(dir, "sandboxApproval.ts"));
      },
    }),
  },
);
