// 文件链接桌面测试：点击真实模型回复里的图片与报告，在工作台打开对应文件。
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "vitest";
import { until } from "./cdp";
import { scenario } from "./scenario";

scenario("LINK-01", "点击回复里的截图和报告", async ({ ui, desktop, step }) => {
  const dir = join(desktop.workspace, "results");
  await mkdir(dir);
  const image = join(
    dir,
    await desktop.screenshot(dir, "侧栏 screenshot.png", await ui.sidebarBounds()),
  );
  await writeFile(join(dir, "report.json"), '{"verified":true}\n');
  await ui.replaceDraft(`E2E 文件链接 ${image}`);
  await ui.enter();
  await until("回复显示三个链接", () => ui.view(`d.querySelectorAll('.assistant a').length === 3`));
  for (const [label, name] of [
    ["实际侧栏截图", "侧栏 screenshot.png"],
    ["验证报告", "report.json"],
  ]) {
    await step(`单击${label}打开 ${name}`, async () => {
      await ui.click(".assistant a", label);
      await until("目标文件成为当前编辑器", async () => (await ui.activeEditorLabel()) === name);
    });
  }
  expect(await ui.view(`d.querySelector('.assistant a:last-of-type').getAttribute('href')`)).toBe(
    "https://example.org",
  );
});
