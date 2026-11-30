// 实机用例：安装本地 Pi 包，重启当前会话并观察新进程注册的命令和文本。
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "vitest";
import { until } from "./cdp";
import { scenario } from "./scenario";

scenario("E2E-34", "应用插件后恢复会话、草稿和插件显示", async ({ ui, directory, step }) => {
  const source = join(directory, "review-extension");
  const id = await ui.view<string>("d.querySelector('#session').dataset.sessionId");
  await ui.replaceDraft("未提交草稿");
  await ui.openSettings();
  await step("安装样例插件并应用", async () => {
    await mkdir(source, { recursive: true });
    await writeFile(
      join(source, "package.json"),
      JSON.stringify({
        name: "sample-review",
        version: "1.0.0",
        pi: { extensions: ["./review.ts"] },
      }),
    );
    await writeFile(
      join(source, "review.ts"),
      `export default function(pi) {
      pi.registerCommand('sample-review', {description:'示例审查', handler: async () => {}});
      pi.on('session_start', (_event,ctx) => {
        ctx.ui.setStatus('permissions','Permissions: auto');
        ctx.ui.setStatus('sandbox','Sandbox: net');
        ctx.ui.setStatus('review','正在检查第 3 个文件');
        ctx.ui.setWidget('review-note',['<b>审查信息</b>'],{placement:'belowEditor'});
      });
    }`,
    );
    await ui.click("#plugin-source");
    await ui.type(source);
    await ui.click("#plugin-install");
    await until("包配置成功", () =>
      ui.view("d.querySelector('.plugin-status')?.textContent.includes('等待应用')"),
    );
    expect(await ui.view("!!d.querySelector('#plugins-terminal')")).toBe(true);
    await ui.click("#plugins-apply");
    await until(
      "新进程发现命令",
      () => ui.view("d.querySelector('#settings')?.textContent.includes('/sample-review')"),
      30000,
    );
    await ui.backToChat();
  });
  await step("核对同一会话和草稿以及插件的纯文本输出", async () => {
    expect(await ui.view("d.querySelector('#session').dataset.sessionId")).toBe(id);
    expect(await ui.view("d.querySelector('#prompt').value")).toBe("未提交草稿");
    expect(await ui.view("d.querySelectorAll('.plugin-display')[0]?.textContent")).toContain(
      "正在检查第 3 个文件",
    );
    expect(await ui.view("d.querySelectorAll('.plugin-display')[1]?.textContent")).toContain(
      "<b>审查信息</b>",
    );
    expect(await ui.view("d.querySelector('.plugin-display')?.textContent")).toBe(
      "正在检查第 3 个文件",
    );
    expect(await ui.view("d.querySelector('.plugin-display b') === null")).toBe(true);
  });
});
