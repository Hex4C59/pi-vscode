// 安装版代码片段：核对语言高亮、明暗主题、展开与完整复制以及文本回退。
import { expect } from "vitest";
import { pythonSnippet, literalSnippet, snippetPrompt } from "../fixtures/codeBlockReply";
import { until } from "./cdp";
import { scenario } from "./scenario";

scenario(
  "E2E-36",
  "将回复代码显示为可复制的语法高亮片段",
  async ({ ui, desktop, directory, artifacts, step }) => {
    const first = ".assistant .code-block";
    await step("在窄栏查看流式回复中的 Python 和引用里的纯文本片段", async () => {
      await ui.resizeSidebar(320);
      await ui.replaceDraft(snippetPrompt);
      await ui.enter();
      await until("模型返回完整回复", () =>
        ui.view("d.querySelector('.assistant')?.textContent.includes('这里是正文。')"),
      );
      expect(await ui.view("d.querySelectorAll('.assistant .code-block').length")).toBe(2);
      expect(await ui.view(`d.querySelector('${first} .code-language').textContent`)).toBe(
        "Python",
      );
      expect(await ui.view("d.querySelector('.assistant p > code').textContent")).toBe("width");
      expect(await ui.view("d.querySelector('.assistant blockquote pre code').textContent")).toBe(
        literalSnippet,
      );
      expect(
        await ui.view(
          "d.querySelector('.assistant img, .assistant pre button, .assistant p button') === null",
        ),
      ).toBe(true);
    });
    for (const theme of [
      "Light Modern",
      process.env.PI_E2E_ONE_DARK_PRO_EXTENSION ? "One Dark Pro" : "Dark Modern",
    ] as const) {
      await step(`${theme} 的关键字、字符串、注释和数字分别着色`, async () => {
        await ui.setColorTheme(theme);
        const inline = await ui.view<{ smaller: boolean; inheritsColor: boolean }>(`(() => {
          const code = d.querySelector('.assistant p > code');
          const style = d.defaultView.getComputedStyle(code);
          const paragraph = d.defaultView.getComputedStyle(code.parentElement);
          return { smaller: parseFloat(style.fontSize) < parseFloat(paragraph.fontSize), inheritsColor: style.color === paragraph.color };
        })()`);
        expect(inline).toEqual({ smaller: true, inheritsColor: true });
        await ui.view("d.querySelector('.assistant p > code').scrollIntoView({block:'start'})");
        artifacts.push(
          await desktop.screenshot(
            directory,
            theme.includes("Light") ? "inline-light.png" : "inline-dark.png",
            await ui.sidebarBounds(),
          ),
        );
        const colors = await ui.view<string[]>(
          `['keyword','string','comment','number'].map(name=>d.defaultView.getComputedStyle(d.querySelector('${first} pre .hljs-'+name)).color)`,
        );
        expect(new Set(colors).size).toBe(4);
        expect(
          await ui.view(
            `d.defaultView.getComputedStyle(d.querySelector('${first} pre code')).backgroundColor`,
          ),
        ).toBe("rgba(0, 0, 0, 0)");
        await ui.view(`d.querySelector('${first}').scrollIntoView({block:'start'})`);
        artifacts.push(
          await desktop.screenshot(
            directory,
            theme.includes("Light") ? "light.png" : "dark.png",
            await ui.sidebarBounds(),
          ),
        );
      });
    }
    await step("折叠时复制全部代码，展开后长行只在代码区域横向滚动", async () => {
      expect(
        await ui.view(`d.querySelector('${first} .code-expand').getAttribute('aria-expanded')`),
      ).toBe("false");
      expect(await ui.view(`d.querySelector('${first} pre code').textContent`)).toBe(
        pythonSnippet.split("\n").slice(0, 16).join("\n"),
      );
      const marker = "Pi E2E 剪贴板起始文本";
      expect((await ui.pasteClipboard(marker)).text).toBe(marker);
      await ui.replaceDraft("");
      await ui.click(`${first} .code-copy`);
      await until("代码块已写入系统剪贴板", () =>
        ui.view(`d.querySelector('${first} .code-feedback').textContent === '已复制'`),
      );
      const pasted = await ui.pasteCurrentClipboard();
      expect(pasted.trusted).toBe(true);
      expect(pasted.text.replaceAll("\r\n", "\n")).toBe(pythonSnippet);
      await until(
        "完整片段出现在草稿中",
        async () => (await ui.view("d.querySelector('#prompt').value")) === pythonSnippet,
      );
      await ui.replaceDraft("");
      await ui.click(`${first} .code-expand`);
      expect(await ui.view(`d.querySelector('${first} pre code').textContent`)).toBe(pythonSnippet);
      expect(
        await ui.view(
          `(() => {const pre=d.querySelector('${first} pre');return pre.scrollWidth>pre.clientWidth && d.documentElement.scrollWidth<=d.documentElement.clientWidth+1;})()`,
        ),
      ).toBe(true);
      await ui.click(`${first} .code-expand`);
      expect(
        await ui.view(`d.querySelector('${first} .code-expand').getAttribute('aria-expanded')`),
      ).toBe("false");
    });
    await step("重载窗口后从历史展开同一段 Python", async () => {
      await ui.reloadWindow();
      await ui.openSidebar();
      await until("从历史恢复代码块", () =>
        ui.view(`d.querySelector('${first} .code-language')?.textContent === 'Python'`),
      );
      await ui.click(`${first} .code-expand`);
      expect(await ui.view(`d.querySelector('${first} pre code').textContent`)).toBe(pythonSnippet);
    });
  },
  { desktop: () => ({ fixtureExtension: process.env.PI_E2E_ONE_DARK_PRO_EXTENSION }) },
);
