// 安装版外观：用参考图中的同一段对话核对宽栏布局、真实元数据和窄栏操作。
import type { AssistantMessage } from "@earendil-works/pi-ai";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, vi } from "vitest";
import { until } from "./cdp";
import { scenario } from "./scenario";

const title = "两数之和代码生成";
const question = "给我生成一段两数之和代码";
const code =
  "function add(a: number, b: number): number {\n  return a + b;\n}\n\nconsole.log(add(2, 3)); // 5";
const reply = `\`\`\`ts\n${code}\n\`\`\``;
const timestamp = new Date(2026, 10, 29, 0, 49).getTime();

function history(workspace: string, agentDir: string) {
  vi.stubEnv("PI_CODING_AGENT_DIR", agentDir);
  try {
    const session = SessionManager.create(workspace);
    session.appendSessionInfo(title);
    session.appendMessage({ role: "user", content: question, timestamp });
    const assistant = (
      content: AssistantMessage["content"],
      stopReason: AssistantMessage["stopReason"],
      elapsed: number,
    ) =>
      session.appendMessage({
        role: "assistant",
        provider: "e2e",
        api: "openai-completions",
        model: "fixture-code",
        timestamp: timestamp + elapsed,
        stopReason,
        content,
        usage: {
          input: 60,
          output: 40,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 100,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
      });
    for (const [i, file] of ["math.ts", "math.test.ts"].entries()) {
      const id = `read-${i}`;
      assistant(
        [{ type: "toolCall", id, name: "read", arguments: { path: file } }],
        "toolUse",
        i * 6000,
      );
      session.appendMessage({
        role: "toolResult",
        toolCallId: id,
        toolName: "read",
        isError: false,
        content: [{ type: "text", text: file }],
        durationMs: 6000,
        timestamp: timestamp + (i + 1) * 6000,
      });
    }
    assistant([{ type: "text", text: reply }], "stop", 12000);
    return session.getSessionId();
  } finally {
    vi.unstubAllEnvs();
  }
}

scenario(
  "E2E-37",
  "在参考图宽度核对对话布局并操作原有入口",
  async ({ ui, desktop, directory, artifacts, step }) => {
    const capture = async (name: string) =>
      artifacts.push(await desktop.screenshot(directory, `${name}.png`, await ui.sidebarBounds()));
    const referenceTheme = Boolean(process.env.PI_E2E_ONE_DARK_PRO_EXTENSION);
    await step("在同主题、同宽度恢复两数之和会话", async () => {
      const id = history(desktop.workspace, desktop.agentDir);
      await ui.setColorTheme(referenceTheme ? "One Dark Pro" : "Dark Modern");
      await ui.resizeSidebar(692);
      await ui.openSessionPicker();
      await ui.selectQuickPick(title);
      await until(
        "参考会话就绪",
        async () =>
          (await ui.session()).id === id &&
          (await ui.view("d.querySelector('.assistant pre code')?.textContent")) === code,
      );
      // 对比静置状态和参考图中的文本选择状态，移开会话标题上的鼠标。
      await ui.click("#conversation");
      await capture("wide");
      await ui.view(
        `(() => {const selection=d.getSelection(), range=d.createRange(); range.selectNodeContents(d.querySelector('.code-block pre code')); selection.removeAllRanges(); selection.addRange(range); return true;})()`,
      );
      await capture("wide-selection");
      if (referenceTheme) {
        const png = await readFile(join(directory, "wide-selection.png"), "base64");
        const selectedPixels = await ui.view<number>(`(async () => {
          const image = new d.defaultView.Image(); image.src = 'data:image/png;base64,${png}'; await image.decode();
          const canvas = d.createElement('canvas'); canvas.width=image.width; canvas.height=image.height;
          const ctx = canvas.getContext('2d'); ctx.drawImage(image,0,0);
          const rgba = ctx.getImageData(0,0,image.width,image.height).data;
          let count=0; for(let i=0;i<rgba.length;i+=4) if(rgba[i]===51 && rgba[i+1]===58 && rgba[i+2]===70) count++;
          return count;
        })()`);
        expect(selectedPixels, "参考图中代码选区底色 #333a46").toBeGreaterThan(1000);
      }
      await ui.view("d.getSelection().removeAllRanges()");
    });
    await step("测量边距、代码首行、步骤和输入框并核对时间模型", async () => {
      const measured = await ui.view<{
        left: number;
        right: number;
        inputLeft: number;
        inputRight: number;
        inputHeight: number;
        codeInset: number;
        codeHeight: number;
        colors: string[];
      }>(
        `(() => {
          const rect = s => d.querySelector(s).getBoundingClientRect();
          const surface = s => d.defaultView.getComputedStyle(d.querySelector(s)).backgroundColor;
          const ctx = d.createElement('canvas').getContext('2d');
          const color = s => {
            ctx.fillStyle = surface('body'); ctx.fillRect(0, 0, 1, 1);
            ctx.fillStyle = surface(s); ctx.fillRect(0, 0, 1, 1);
            return 'rgb(' + ctx.getImageData(0, 0, 1, 1).data.slice(0, 3).join(', ') + ')';
          };
          const w = d.defaultView.innerWidth, block = rect('.code-block'), c = rect('#composer');
          return {left:block.left, right:w-block.right, inputLeft:c.left, inputRight:w-c.right,
            inputHeight:c.height, codeInset:rect('.code-block pre code').top-block.top, codeHeight:block.height,
            colors:['body','.user','.code-block','#composer'].map(color)};
        })()`,
      );
      await writeFile(join(directory, "geometry.json"), JSON.stringify(measured, null, 2));
      artifacts.push("geometry.json");
      expect(measured.left).toBeCloseTo(24, 0);
      expect(measured.right).toBeCloseTo(16, 0);
      expect(measured.inputLeft).toBeCloseTo(12, 0);
      expect(measured.inputRight).toBeCloseTo(12, 0);
      expect(measured.inputHeight).toBeGreaterThanOrEqual(74);
      expect(measured.inputHeight).toBeLessThanOrEqual(82);
      expect(measured.codeInset).toBeLessThanOrEqual(15);
      expect(measured.codeHeight).toBeGreaterThanOrEqual(114);
      expect(measured.codeHeight).toBeLessThanOrEqual(126);
      if (referenceTheme)
        expect(measured.colors).toEqual([
          "rgb(33, 37, 43)",
          "rgb(40, 46, 54)",
          "rgb(40, 44, 52)",
          "rgb(29, 31, 35)",
        ]);
      expect(await ui.view("d.querySelector('#session')?.textContent")).toContain("Pi");
      expect(await ui.view("d.querySelector('.request-time')?.dateTime")).toBe(
        new Date(timestamp).toISOString(),
      );
      expect(await ui.view("d.querySelector('.reply-footer time')?.dateTime")).toBe(
        new Date(timestamp + 12000).toISOString(),
      );
      expect(await ui.view("d.querySelector('.reply-footer')?.textContent")).toContain(
        "fixture-code",
      );
      expect(await ui.view("d.querySelectorAll('.reply-footer').length")).toBe(1);
      expect(await ui.view("d.querySelector('.reply-footer').textContent")).toContain("300 tokens");
      expect(await ui.view("d.querySelector('.execution-heading')?.innerText")).toMatch(
        /2\s*步[\s\S]*12\s*秒/,
      );
    });
    await step("复制整条 Markdown，打开步骤详情，再从分隔线新建会话", async () => {
      const marker = "复制前的内容";
      expect((await ui.pasteClipboard(marker)).text).toBe(marker);
      await ui.replaceDraft("");
      await ui.click(".reply-copy");
      await until("复制完成", () =>
        ui.view("d.querySelector('.reply-footer [role=status]')?.textContent === '已复制'"),
      );
      expect((await ui.pasteCurrentClipboard()).text.replaceAll("\r\n", "\n")).toBe(reply);
      await ui.replaceDraft("");
      await ui.click(".execution-heading");
      await ui.click(".tool summary");
      expect(await ui.view("d.querySelector('.tool[open] pre')?.textContent")).toContain("math.ts");
      await ui.click(".execution-heading");
      await ui.setColorTheme("Light Modern");
      await ui.resizeSidebar(320);
      await capture("light-320");
      await ui.setColorTheme("Dark High Contrast");
      await ui.resizeSidebar(280);
      await capture("contrast-280");
      expect(await ui.view("d.documentElement.scrollWidth - d.defaultView.innerWidth")).toBe(0);
      await ui.click("#conversation-restart");
      await until("新会话就绪", () =>
        ui.view(
          "d.querySelector('#empty').checkVisibility() && !d.querySelector('#new-session').disabled",
        ),
      );
      await ui.openSessionPicker();
      await ui.selectQuickPick(title);
      await until("返回同一段会话", () =>
        ui.view("d.querySelector('.assistant pre code')?.textContent === " + JSON.stringify(code)),
      );
    });
  },
  { desktop: () => ({ fixtureExtension: process.env.PI_E2E_ONE_DARK_PRO_EXTENSION }) },
);
