// 桌面回归：从历史选择器打开有执行记录的会话，核对窄栏摘要、明细与截图。
import type { AssistantMessage } from "@earendil-works/pi-ai";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { expect, vi } from "vitest";
import { until } from "./cdp";
import { scenario } from "./scenario";

const title = "修复深色主题的标题对比度";
const question = "检查深色主题，修复标题对比度并记录结果。";
const reply = "已修复标题颜色，主题检查全部通过。";
const single = {
  name: "bash",
  args: { command: "git status --short" },
  output: " M src/theme.css",
};
const actions = [
  {
    name: "bash",
    args: { command: "npm run test:theme" },
    output: "标题对比度不足：3.2 < 4.5",
    failed: true,
  },
  {
    name: "edit",
    args: { path: "src/theme.css", edits: [{ oldText: "color: #666", newText: "color: #ddd" }] },
    output: "已替换标题文字颜色。",
  },
  {
    name: "write",
    args: {
      path: "docs/accessibility/reports/dark-theme-heading-contrast.md",
      content: "标题对比度已达标。",
    },
    output: "检查报告已保存。",
  },
  {
    name: "bash",
    args: { command: "npm run test:theme -- --reporter=verbose" },
    output: "通过 6 项主题检查。",
  },
] as const;

function seedHistory(workspace: string, agentDir: string) {
  vi.stubEnv("PI_CODING_AGENT_DIR", agentDir);
  try {
    const session = SessionManager.create(workspace);
    const assistant = (
      content: AssistantMessage["content"],
      stopReason: AssistantMessage["stopReason"],
    ) =>
      session.appendMessage({
        role: "assistant",
        api: "openai-completions",
        provider: "e2e",
        model: "fixture",
        content,
        stopReason,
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
    session.appendSessionInfo(title);
    session.appendMessage({ role: "user", content: "方便", timestamp: Date.now() });
    assistant([{ type: "text", text: "可以。" }], "stop");
    session.appendMessage({
      role: "user",
      content: question,
      timestamp: Date.now(),
    });
    for (const [index, action] of [single, ...actions].entries()) {
      const id = `call-${index}`;
      assistant(
        [
          {
            type: "toolCall",
            id,
            name: action.name,
            arguments: action.args,
          },
        ],
        "toolUse",
      );
      session.appendMessage({
        role: "toolResult",
        toolCallId: id,
        toolName: action.name,
        isError: "failed" in action,
        content: [{ type: "text", text: action.output }],
        timestamp: Date.now(),
      });
      if (index === 0)
        assistant(
          [{ type: "text", text: "当前只改动了主题样式。我会运行检查并修复失败项。" }],
          "stop",
        );
    }
    assistant([{ type: "text", text: reply }], "stop");
    return session.getSessionId();
  } finally {
    vi.unstubAllEnvs();
  }
}

scenario(
  "E2E-31",
  "历史执行记录在窄侧栏收起并可逐步查看",
  async ({ ui, desktop, directory, artifacts, step }) => {
    const group = "details.execution-group";
    const heading = `${group} > summary.execution-heading`;
    const capture = async (name: string) =>
      artifacts.push(
        await desktop.screenshot(directory, `${name}-sidebar.png`, await ui.sidebarBounds()),
      );
    const fits = async () => {
      const widths = await ui.view<number[]>(
        `[d.documentElement, d.querySelector('#conversation'), d.querySelector('#entries'), ...d.querySelectorAll('details[open], summary')].filter(el => el.checkVisibility()).map(el => el.scrollWidth - el.clientWidth)`,
      );
      expect(Math.max(...widths), "280px 侧栏及可见步骤没有水平溢出").toBeLessThanOrEqual(1);
    };
    await step("从选择器恢复隔离工作区的真实 Pi 历史并读到最终回复", async () => {
      const id = seedHistory(desktop.workspace, desktop.agentDir);
      await ui.openSessionPicker();
      await ui.selectQuickPick(title);
      await until("切到目标历史", async () => (await ui.session()).id === id);
      await until("读到最终回复", () =>
        ui.view(
          `[...d.querySelectorAll('.assistant p')].at(-1)?.innerText.trim() === ${JSON.stringify(reply)}`,
        ),
      );
      expect(await ui.view(`d.querySelectorAll('details.tool').length`)).toBe(actions.length + 1);
      await ui.resizeSidebar(280);
      const layout = await ui.view<{
        extraWidth: number;
        rightGap: number;
        longText: string;
        wraps: boolean;
        overflow: number;
      }>(`(() => {
        const [short, long] = d.querySelectorAll('.entry.user');
        const text = d.createRange();
        text.selectNodeContents(short.querySelector('div').firstChild);
        const bubble = short.getBoundingClientRect();
        return {
          extraWidth: bubble.width - text.getBoundingClientRect().width,
          rightGap: short.parentElement.getBoundingClientRect().right - bubble.right,
          longText: long.innerText.trim(),
          wraps: long.getBoundingClientRect().height > bubble.height,
          overflow: long.scrollWidth - long.clientWidth,
        };
      })()`);
      expect(layout.extraWidth).toBeLessThanOrEqual(30);
      expect(Math.abs(layout.rightGap)).toBeLessThanOrEqual(1);
      expect(layout.longText).toBe(question);
      expect(layout.wraps).toBe(true);
      expect(layout.overflow).toBe(0);
      expect(await ui.view(`[...d.querySelectorAll('.assistant')].at(-1).innerText.trim()`)).toBe(
        reply,
      );
      await ui.view(`d.querySelector('.entry.user').scrollIntoView({block: 'start'})`);
      await capture("history");
    });
    await step("四步合为一个默认收起的原生摘要，单步和最终回复可直接看到", async () => {
      expect(await ui.view(`d.querySelectorAll('${heading}').length`)).toBe(1);
      expect(await ui.view(`d.querySelector('${group}').open`)).toBe(false);
      const summary = await ui.view<string>(`d.querySelector('${heading}').innerText`);
      expect(summary).toMatch(/4\s*步/);
      expect(summary).toMatch(/1\s*步失败/);
      const lone = "details.tool:not(.execution-group details.tool) > summary";
      expect(await ui.view(`d.querySelectorAll('${lone}').length`)).toBe(1);
      expect(await ui.view(`d.querySelector('#conversation').innerText`)).toContain(
        single.args.command,
      );
      expect(await ui.view(`d.querySelector('#conversation').innerText`)).toContain(reply);
      expect(await ui.view(`d.querySelector('#conversation').innerText`)).not.toContain(
        actions[0].args.command,
      );
      await fits();
      await capture("collapsed");
    });
    await step("展开组，逐条核对命令、路径、状态及原始输入输出", async () => {
      await ui.click(heading);
      const summaries = `${group} details.tool > summary`;
      const rows = await ui.view<string[]>(
        `[...d.querySelectorAll('${summaries}')].map(el => el.innerText)`,
      );
      expect(rows).toHaveLength(actions.length);
      for (const [i, { args }] of actions.entries())
        expect(rows[i]).toContain("command" in args ? args.command : args.path);
      await fits();
      await ui.view(`d.querySelector('${heading}').scrollIntoView({block: 'start'})`);
      await capture("expanded");
      await ui.resizeSidebar(400);
      await ui.view(`d.querySelector('${heading}').scrollIntoView({block: 'center'})`);
      await capture("expanded-400");
      await ui.resizeSidebar(280);
      for (const [index, action] of actions.entries()) {
        await ui.click(summaries, rows[index].trim());
        const card = `${group} details.tool[open]`;
        expect(await ui.view(`d.querySelector('${card} [data-status]').dataset.status`)).toBe(
          "failed" in action ? "error" : "done",
        );
        const blocks = await ui.view<string[]>(
          `[...d.querySelectorAll('${card} pre')].map(el => el.innerText)`,
        );
        expect(blocks).toHaveLength(2);
        expect(JSON.parse(blocks[0])).toEqual(action.args);
        expect(blocks[1]).toBe(action.output);
        await fits();
        if (index === 0) await capture("failed-step");
        await ui.click(`${card} > summary`);
      }
      await ui.click(heading);
      expect(await ui.view(`d.querySelector('${group}').open`)).toBe(false);
    });
  },
);
