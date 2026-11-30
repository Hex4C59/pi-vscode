// 启动计时：在独立桌面窗口记录打开侧栏到会话可用的耗时。
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { expect, test, vi } from "vitest";
import { until } from "./cdp";
import { createDesktop } from "./desktop";
import { workbench } from "./workbench";

test("STARTUP-01 首次打开侧栏并等待会话可用", async () => {
  const desktop = await createDesktop();
  try {
    const { cdp, page } = await desktop.start();
    const ui = workbench(cdp, page);
    const start = performance.now();
    await ui.showSidebar();
    await ui.waitForModel();
    const elapsed = Math.round(performance.now() - start);
    console.info(`打开侧栏到会话可用 ${elapsed} ms`);
    expect((await ui.session()).id).toBeTruthy();
  } finally {
    await desktop.close();
  }
});

test("STARTUP-03 握手期间显示 Pi 启动标志，就绪后进入对话", async () => {
  const desktop = await createDesktop({
    async prepare({ workspace, agentDir }) {
      const extensions = join(agentDir, "extensions");
      await mkdir(extensions, { recursive: true });
      await writeFile(
        join(extensions, "startup-gate.js"),
        `import { existsSync } from 'node:fs';
export default pi => pi.on('session_start', async () => {
  while (!existsSync(${JSON.stringify(join(workspace, "release-startup"))})) await new Promise(resolve => setTimeout(resolve, 50));
});`,
      );
    },
  });
  try {
    const { cdp, page } = await desktop.start();
    const ui = workbench(cdp, page);
    await ui.showSidebar();
    await until("页面已挂载", () => ui.view(`!!d.querySelector('#session')`));
    expect(await ui.view(`d.querySelector('#pi-startup')?.checkVisibility() ?? false`)).toBe(true);
    expect(await ui.view(`d.querySelector('#session').checkVisibility()`)).toBe(false);
    expect.soft(await ui.view(`d.querySelector('#pi-startup').innerText.trim()`)).toBe("");
    if (
      await ui.view(`d.defaultView.matchMedia('(prefers-reduced-motion: no-preference)').matches`)
    ) {
      // 首轮落定后再截两帧，能区分持续循环和停在末帧。
      await delay(3000);
      const bounds = await ui.sidebarBounds();
      const clip = {
        x: Math.floor(bounds.x + bounds.width / 2 - 48),
        y: Math.floor(bounds.y + bounds.height / 2 - 48),
        width: 96,
        height: 144,
      };
      const directory = join(
        process.env.PI_E2E_REPORT_DIR ?? "test-results/e2e/direct",
        "STARTUP-03",
      );
      const capture = async (name: string) =>
        readFile(join(directory, await desktop.screenshot(directory, name, clip)));
      const first = await capture("cycle-first.png");
      await until(
        "标志进入下一轮动画",
        async () => !first.equals(await capture("cycle-next.png")),
        3500,
      );
    }
    await writeFile(join(desktop.workspace, "release-startup"), "");
    await ui.waitForModel();
    expect(await ui.view(`d.querySelector('#pi-startup').checkVisibility()`)).toBe(false);
    expect(await ui.view(`d.querySelector('#prompt').checkVisibility()`)).toBe(true);
  } finally {
    await desktop.close();
  }
});

test("STARTUP-02 长会话先显示最近记录，再按需读取更早记录", async () => {
  const turns = 480;
  const desktop = await createDesktop({
    async prepare({ workspace, agentDir }) {
      vi.stubEnv("PI_CODING_AGENT_DIR", agentDir);
      try {
        const session = SessionManager.create(workspace);
        for (let i = 0; i < turns; i++) {
          session.appendMessage({ role: "user", content: `问题 ${i}`, timestamp: Date.now() });
          session.appendMessage({
            role: "assistant",
            api: "openai-completions",
            provider: "e2e",
            model: "fixture",
            content: [
              { type: "text", text: `**答复 ${i}**\n\n` + "- 核对文件和测试结果\n".repeat(8) },
            ],
            stopReason: "stop",
            usage: {
              input: 0,
              output: 0,
              cacheRead: 0,
              cacheWrite: 0,
              totalTokens: 0,
              cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
            },
            timestamp: Date.now(),
          });
        }
      } finally {
        vi.unstubAllEnvs();
      }
    },
  });
  try {
    const { cdp, page } = await desktop.start();
    const ui = workbench(cdp, page);
    const start = performance.now();
    await ui.openSidebar();
    await until("最近回复可读", () =>
      ui.view(
        `Array.from(d.querySelectorAll('.assistant strong')).at(-1)?.textContent === '答复 479'`,
      ),
    );
    console.info(`长会话打开到最新回复可读 ${Math.round(performance.now() - start)} ms`);
    expect(await ui.view(`d.querySelectorAll('#entries article').length`)).toBe(60);
    await ui.view(`d.querySelector('#conversation > button').scrollIntoView({block:'center'})`);
    await ui.click("#conversation > button");
    await until("较早一页和最后一条回复同时存在", () =>
      ui.view(
        `d.querySelectorAll('#entries article').length === 120 && d.querySelector('.entry.user div').textContent === '问题 420' && Array.from(d.querySelectorAll('.assistant strong')).at(-1).textContent === '答复 479'`,
      ),
    );
  } finally {
    await desktop.close();
  }
});
