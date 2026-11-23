// E2E：通过实际输入验证文件修改、会话恢复和启动失败后进入终端。
import { execFile } from "node:child_process";
import { copyFile, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { expect, test } from "vitest";
import { editedText, finalText, originalText, slowText } from "../fixtures/fake-model-server";
import { piVersion } from "../fixtures/piVersion";
import { projectCommand, projectCommandDescription } from "../fixtures/pi-extension-rpc/project";
import {
  startupCommand,
  startupCommandResult,
  startupKeepAliveEnv,
  startupPromptMessage,
  startupPromptTitle,
  startupRecordEnv,
  startupRpcStderr,
  type StartupRecord,
} from "../fixtures/pi-extension-rpc/startup";
import { until } from "./cdp";
import { createDesktop } from "./desktop";
import { workbench } from "./workbench";

type Scenario = (context: {
  ui: ReturnType<typeof workbench>;
  desktop: Awaited<ReturnType<typeof createDesktop>>;
  directory: string;
  artifacts: string[];
  step: <T>(name: string, run: () => Promise<T>) => Promise<T>;
}) => Promise<void>;

type ScenarioOptions = {
  desktop?: (directory: string) => Parameters<typeof createDesktop>[0];
  waitForModel?: boolean;
};

function scenario(
  id: string,
  name: string,
  run: Scenario,
  { desktop: desktopOptions, waitForModel = true }: ScenarioOptions = {},
) {
  test(`${id} ${name}`, async () => {
    const directory = resolve(process.env.PI_E2E_REPORT_DIR ?? "test-results/e2e/direct", id);
    await mkdir(directory, { recursive: true });
    const desktop = await createDesktop(desktopOptions?.(directory));
    const steps: string[] = [];
    const artifacts: string[] = [];
    let current = "启动独立编辑器";
    const step = async <T>(name: string, action: () => Promise<T>) => {
      current = name;
      const value = await action();
      steps.push(name);
      return value;
    };
    try {
      const { cdp, page } = await desktop.start();
      steps.push(current);
      const ui = workbench(cdp, page);
      await step(
        waitForModel ? "从命令面板打开辅助侧栏并连接 Pi" : "从命令面板打开辅助侧栏",
        waitForModel ? ui.openSidebar : ui.showSidebar,
      );
      await run({ ui, desktop, directory, artifacts, step });
      artifacts.push(await desktop.screenshot(directory, "screen.png"));
      await writeFile(
        join(directory, "steps.json"),
        JSON.stringify({ id, steps, artifacts }, null, 2),
      );
    } catch (error) {
      artifacts.push(
        ...(await desktop.capture(directory).catch(async (captureError) => {
          await writeFile(join(directory, "capture-error.txt"), String(captureError));
          return ["capture-error.txt"];
        })),
      );
      await writeFile(
        join(directory, "steps.json"),
        JSON.stringify({ id, steps, failedStep: current, artifacts }, null, 2),
      );
      throw new Error(`${id} ${current}\n${String(error)}`, { cause: error });
    } finally {
      await desktop.close();
    }
  });
}

scenario("E2E-01", "在辅助侧栏发送选区并修改文件", async ({ ui, desktop, step }) => {
  await step("选中编辑器文本并加入草稿", async () => {
    await ui.selectFixture();
    await ui.click("#attach");
    await until("选区和相对路径进入草稿", () =>
      ui.view(
        `d.querySelector('#prompt')?.value.includes('fixture.txt:1-1') && d.querySelector('#prompt').value.includes(${JSON.stringify(originalText)})`,
      ),
    );
  });
  await step("按 Enter 发送选区和修改请求", async () => {
    await ui.click("#prompt");
    await ui.endOfDraft();
    await ui.type("\n\nE2E 修改文件");
    await ui.enter();
    await until("Pi 发送包含选区的请求", () =>
      desktop.model.requests.some(
        ({ role, text }) =>
          role === "user" && text.includes("E2E 修改文件") && text.includes(originalText),
      ),
    );
  });
  await step("确认工具完成且文件实际变化", async () => {
    await until("edit 工具显示完成", () =>
      ui.view(
        `d.querySelector('.tool summary')?.textContent.includes('edit') && d.querySelector('.tool [data-status="done"]')?.textContent === '完成'`,
      ),
    );
    await ui.click(".tool summary");
    expect(
      await ui.view(
        `d.querySelector('details.tool[open] pre')?.textContent.includes('fixture.txt')`,
      ),
    ).toBe(true);
    expect(await readFile(join(desktop.workspace, "fixture.txt"), "utf8")).toBe(`${editedText}\n`);
  });
  await step("确认 Markdown 和清空草稿", async () => {
    await until("显示加粗的模型回复", () =>
      ui.view(`d.querySelector('.assistant strong')?.textContent === ${JSON.stringify(finalText)}`),
    );
    expect(await ui.view(`d.querySelector('.assistant pre code')?.textContent.trim()`)).toBe(
      editedText,
    );
    expect(await ui.view(`d.querySelector('.assistant img') === null`)).toBe(true);
    expect(await ui.view(`d.querySelector('#prompt')?.value`)).toBe("");
    // 收起工具卡后回到底部，结束截图才能同时看到回复和输入区。
    await ui.view(
      `(() => { const el = d.querySelector('#conversation'); if (el) el.scrollTop = el.scrollHeight; return true; })()`,
    );
  });
});

scenario(
  "E2E-02",
  "停止流式回复后继续提问",
  async ({ ui, desktop, directory, artifacts, step }) => {
    await step("发送慢速请求并看到部分回复", async () => {
      await ui.click("#prompt");
      await ui.type("E2E 慢速回复");
      await ui.enter();
      await until("停止按钮和部分回复可见", () =>
        ui.view(
          `d.querySelector('#stop')?.checkVisibility() && d.querySelector('.assistant')?.textContent.includes(${JSON.stringify(slowText)})`,
        ),
      );
    });
    await step("点击停止并等待模型连接关闭", async () => {
      await ui.click("#stop");
      await until("停止按钮隐藏并提示已停止", () =>
        ui.view(
          `!d.querySelector('#stop')?.checkVisibility() && [...d.querySelectorAll('.notice')].some(el => el.textContent === '已停止。')`,
        ),
      );
      await until("模型收到流式连接取消", () => desktop.model.cancelled === 1);
      artifacts.push(await desktop.screenshot(directory, "stopped.png"));
    });
    await step("发送下一轮并收到回复", async () => {
      await ui.click("#prompt");
      await ui.type("E2E 下一轮");
      await ui.enter();
      await until("下一轮收到最终回复", () =>
        ui.view(
          `d.querySelector('.assistant strong')?.textContent === ${JSON.stringify(finalText)}`,
        ),
      );
    });
  },
);

scenario(
  "E2E-03",
  "重开侧栏保留草稿和历史，新会话清空历史",
  async ({ ui, desktop, directory, artifacts, step }) => {
    await step("发送一轮并填写未发送草稿", async () => {
      await ui.click("#prompt");
      await ui.type("E2E 保留历史");
      await ui.enter();
      await until("回复结束", () =>
        ui.view(
          `d.querySelector('.assistant strong')?.textContent === ${JSON.stringify(finalText)} && !d.querySelector('#new-session')?.disabled`,
        ),
      );
      await ui.click("#prompt");
      await ui.type("E2E 未发送草稿");
    });
    await step("收起再打开侧栏并检查恢复", async () => {
      await ui.hideSidebar();
      await ui.openSidebar();
      await until("历史和草稿均恢复", () =>
        ui.view(
          `d.querySelector('#entries')?.textContent.includes('E2E 保留历史') && d.querySelector('.assistant strong')?.textContent === ${JSON.stringify(finalText)} && d.querySelector('#prompt')?.value === 'E2E 未发送草稿'`,
        ),
      );
      artifacts.push(await desktop.screenshot(directory, "restored.png"));
    });
    await step("点击新会话并检查历史清空", async () => {
      await ui.click("#new-session");
      await until("历史为空并显示起始页", () =>
        ui.view(
          `d.querySelector('#entries')?.children.length === 0 && d.querySelector('#empty')?.checkVisibility() && !d.querySelector('#new-session')?.disabled`,
        ),
      );
    });
  },
);

const runCli = promisify(execFile);
const startupRecordFile = "startup.jsonl";

// AC-01 两条用例用同一份工作区内容和同一个项目扩展，只换 Pi 的项目信任配置。
// 断言只针对项目命令的名称，选择器里还有 Pi 1.6.0 自带的 llama、mcp。
for (const { id, trust, name, expected } of [
  {
    id: "AC-01-trusted",
    trust: "always",
    name: "信任项目时命令选择器只有一条项目命令",
    expected: 1,
  },
  {
    id: "AC-01-untrusted",
    trust: "never",
    name: "拒绝信任时命令选择器没有项目命令",
    expected: 0,
  },
]) {
  scenario(
    id,
    name,
    async ({ ui, desktop, directory, artifacts, step }) => {
      const items = await step("打开命令选择器并按项目命令名筛选", async () => {
        await ui.click("#command");
        await until("命令选择器已打开", ui.quickPickOpen);
        await ui.filterQuickPick(projectCommand);
        await until(
          "筛选出结果行",
          async () => !expected || (await ui.quickPickItems()).length > 0,
        );
        artifacts.push(await desktop.screenshot(directory, "commands.png"));
        return ui.quickPickItems();
      });
      await step("核对项目命令的条目数、描述和来源", async () => {
        await writeFile(join(directory, "commands.json"), JSON.stringify(items, null, 2));
        artifacts.push("commands.json");
        const matched = items.filter((item) => item.label === projectCommand);
        expect(matched, JSON.stringify(items)).toHaveLength(expected);
        if (expected)
          expect(matched[0]).toEqual({
            label: projectCommand,
            description: projectCommandDescription,
            detail: "项目",
          });
      });
    },
    {
      desktop: () => ({
        async prepare({ workspace, agentDir }) {
          const extensions = join(workspace, ".pi", "extensions");
          const settingsPath = join(agentDir, "settings.json");
          const settings = JSON.parse(await readFile(settingsPath, "utf8"));
          await mkdir(extensions, { recursive: true });
          await Promise.all([
            copyFile("tests/fixtures/pi-extension-rpc/project.ts", join(extensions, "project.ts")),
            writeFile(settingsPath, JSON.stringify({ ...settings, defaultProjectTrust: trust })),
          ]);
        },
      }),
    },
  );
}

// 两种情况下 Pi 都发出 confirm，只有 session_start 返回后才读取 stdin。
// 保活时握手等到超时，无活跃句柄时 Pi 自行退出 0。
for (const { id, failure, otherFailure, keepAlive } of [
  { id: "AC-03-timeout", failure: "连接超时", otherFailure: "进程退出", keepAlive: true },
  { id: "AC-03-exit", failure: "进程退出", otherFailure: "连接超时", keepAlive: false },
]) {
  const options: ScenarioOptions = {
    waitForModel: false,
    desktop: (directory) => ({
      env: {
        [startupRecordEnv]: join(directory, startupRecordFile),
        [startupKeepAliveEnv]: keepAlive ? "1" : "0",
      },
      async prepare({ workspace, agentDir }) {
        const extensions = join(workspace, ".pi", "extensions");
        const settingsPath = join(agentDir, "settings.json");
        const settings = JSON.parse(await readFile(settingsPath, "utf8"));
        await mkdir(extensions, { recursive: true });
        await Promise.all([
          copyFile("tests/fixtures/pi-extension-rpc/startup.ts", join(extensions, "startup.ts")),
          writeFile(settingsPath, JSON.stringify({ ...settings, defaultProjectTrust: "always" })),
          writeFile(join(directory, startupRecordFile), ""),
        ]);
      },
    }),
  };

  scenario(
    id,
    `启动${failure}后在 Pi 终端中应答`,
    async ({ ui, desktop, directory, artifacts, step }) => {
      const save = async (file: string, text: string) => {
        await writeFile(join(directory, file), text);
        artifacts.push(file);
      };
      const waitForRecord = (mode: StartupRecord["mode"]) =>
        until(`Pi ${mode} 写入启动记录`, async () =>
          (await readFile(join(directory, startupRecordFile), "utf8"))
            .split("\n")
            .filter(Boolean)
            .map((line) => JSON.parse(line) as StartupRecord)
            .find((record) => record.mode === mode),
        );
      const checkVersion = async ({ mode, nodePath, cliPath }: StartupRecord) => {
        const { stdout } = await runCli(nodePath, [cliPath, "--version"], { timeout: 5_000 });
        await save(`${mode}-version.txt`, stdout);
        expect(stdout.trim()).toBe(piVersion);
      };

      const rpc = await step("确认随包 Pi 已加载启动扩展并保存 CLI 版本", async () => {
        const record = await waitForRecord("rpc");
        artifacts.push(startupRecordFile);
        expect(record.cwd).toBe(await realpath(desktop.workspace));
        await checkVersion(record);
        return record;
      });
      await step(`侧栏显示${failure}、confirm 和 stderr`, async () => {
        const diagnostic = await until(
          "侧栏显示连接失败后的状态",
          () =>
            ui.view<string>(`(() => {
          const box = d.querySelector('#diagnostic');
          const stderr = box?.querySelector('.diagnostic-stderr');
          if (!box?.checkVisibility() || !stderr) return '';
          return JSON.stringify({
            kind: box.querySelector('.diagnostic-kind')?.dataset.kind ?? '',
            text: box.innerText,
            stderr: stderr.textContent ?? '',
            // stderr 里的尖括号要按纯文本留下，不能被 Markdown 解析成元素。
            stderrChildren: stderr.childElementCount,
            methods: box.querySelector('.diagnostic-methods')?.textContent ?? '',
            connect: d.querySelector('#connect')?.checkVisibility() ?? false,
            openTerminal: d.querySelector('#open-terminal')?.checkVisibility() ?? false,
          });
        })()`),
          keepAlive ? 40_000 : 10_000,
        );
        await save("sidebar-status.txt", `${diagnostic}\n`);
        const actual = JSON.parse(diagnostic) as Record<string, string | number | boolean>;
        const text = String(actual.text);
        const summary = text.replace(startupRpcStderr, "");
        expect(actual, text).toMatchObject({
          kind: keepAlive ? "timeout" : "process_exit",
          stderr: startupRpcStderr,
          stderrChildren: 0,
          connect: true,
          openTerminal: true,
        });
        expect(
          {
            [failure]: summary.includes(failure),
            [otherFailure]: summary.includes(otherFailure),
            confirm: /\bconfirm\b/.test(summary),
          },
          text,
        ).toEqual({ [failure]: true, [otherFailure]: false, confirm: true });
      });
      artifacts.push(await desktop.screenshot(directory, "sidebar.png"));
      await step("点击在 Pi 终端中打开并核对旧进程和启动目录", async () => {
        await ui.click("button", "在 Pi 终端中打开");
        const tui = await waitForRecord("tui");
        expect(tui).toMatchObject({
          cwd: rpc.cwd,
          cliPath: rpc.cliPath,
          rpcPid: rpc.pid,
          rpcExited: true,
        });
        expect(tui.pid).not.toBe(rpc.pid);
        await checkVersion(tui);
      });
      await step("看到原启动提示并回答后运行测试命令", async () => {
        const prompt = await until("终端显示同一启动确认", async () => {
          const text = await ui.readTerminalText();
          return text.includes(startupPromptTitle) && text.includes(startupPromptMessage)
            ? text
            : "";
        });
        await save("terminal-prompt.txt", prompt);
        artifacts.push(await desktop.screenshot(directory, "terminal.png"));
        await ui.sendTerminalLine("");
        await until(
          "启动确认已关闭",
          async () => !(await ui.readTerminalText()).includes(startupPromptTitle),
        );
        await ui.sendTerminalLine(`/${startupCommand}`);
        const result = await until("终端显示测试命令的结果", async () => {
          const text = await ui.readTerminalText();
          return text.includes(startupCommandResult) ? text : "";
        });
        await save("terminal-result.txt", result);
      });
    },
    options,
  );
}
