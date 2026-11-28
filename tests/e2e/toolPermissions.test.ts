// 权限桌面用例：通过真实 Pi 检查批准前无副作用、三种模式和会话接续。
import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "vitest";
import { editedText, originalText } from "../fixtures/fake-model-server";
import { until } from "./cdp";
import { scenario } from "./scenario";
import type { workbench } from "./workbench";

type Ui = ReturnType<typeof workbench>;
const options = {
  desktop: () => ({
    prepare: async ({ workspace, agentDir }: { workspace: string; agentDir: string }) => {
      await mkdir(join(workspace, ".pi", "extensions"), { recursive: true });
      await copyFile(
        "tests/fixtures/permissionTools.ts",
        join(workspace, ".pi", "extensions", "permissions.ts"),
      );
      const settings = JSON.parse(
        await readFile(join(agentDir, "settings.json"), "utf8"),
      ) as Record<string, unknown>;
      await writeFile(
        join(agentDir, "settings.json"),
        JSON.stringify({ ...settings, defaultProjectTrust: "always" }),
      );
    },
  }),
};

async function send(ui: Ui, text: string) {
  await until("会话空闲", () => ui.view(`!d.querySelector('#permission-mode')?.disabled`));
  const before = await ui.view<number>(`d.querySelectorAll('.tool').length`);
  await ui.replaceDraft(text);
  await ui.enter();
  await until("本次工具卡片已出现", () =>
    ui.view(`d.querySelectorAll('.tool').length > ${before}`),
  );
}

async function approval(ui: Ui, tool: string) {
  await until(`等待 ${tool} 审批`, () =>
    ui.view(
      `d.querySelector('#interaction')?.textContent.includes(${JSON.stringify(tool)}) && !!d.querySelector('#tool-allow')`,
    ),
  );
}

async function settled(ui: Ui, result: "done" | "error" = "done") {
  await until("工具结算并恢复输入", () =>
    ui.view(
      `!d.querySelector('#interaction') && !d.querySelector('#permission-mode')?.disabled && [...d.querySelectorAll('.tool [data-status]')].at(-1)?.dataset.status === ${JSON.stringify(result)}`,
    ),
  );
}

async function mode(ui: Ui, value: string, sessionId: string) {
  await ui.click("#permission-mode");
  await ui.click(`[role="menuitemradio"][data-mode="${value}"]`);
  await until("新权限已生效，仍是原会话", () =>
    ui.view(
      `d.querySelector('#permission-applied')?.dataset.mode === ${JSON.stringify(value)} && d.querySelector('#session')?.dataset.sessionId === ${JSON.stringify(sessionId)} && !d.querySelector('#permission-mode')?.disabled`,
    ),
  );
}

scenario(
  "E2E-26",
  "确认模式下拒绝、批准与停止 Shell 和第三方工具，嵌套调用再次确认",
  async ({ ui, desktop, step }) => {
    const commandFile = join(desktop.workspace, "command-result.txt");
    const extensionFile = join(desktop.workspace, "extension-result.txt");
    await step("默认确认模式，拒绝命令不产生副作用", async () => {
      expect(await ui.view(`d.querySelector('#permission-applied')?.dataset.mode`)).toBe("confirm");
      await send(ui, "E2E 权限 bash 拒绝");
      await approval(ui, "bash");
      await expect(stat(commandFile)).rejects.toMatchObject({ code: "ENOENT" });
      await ui.click("#tool-deny");
      await settled(ui, "error");
      await expect(stat(commandFile)).rejects.toMatchObject({ code: "ENOENT" });
    });
    await step("重开保留待审批请求，批准后执行命令", async () => {
      await send(ui, "E2E 权限 bash 批准");
      await approval(ui, "bash");
      const id = await ui.view(`d.querySelector('#interaction')?.dataset.approvalId`);
      await ui.hideSidebar();
      await ui.attachSidebar();
      await approval(ui, "bash");
      expect(await ui.view(`d.querySelector('#interaction')?.dataset.approvalId`)).toBe(id);
      await expect(stat(commandFile)).rejects.toMatchObject({ code: "ENOENT" });
      await ui.click("#tool-allow");
      await settled(ui);
      expect(await readFile(commandFile, "utf8")).toBe("command executed");
    });
    await step("第三方工具的只读提示不跳过确认，停止不执行", async () => {
      await send(ui, "E2E 权限 extension 停止");
      await approval(ui, "fixture_permission_tool");
      await ui.click("#stop");
      await until("停止后审批清除", () =>
        ui.view(
          `!d.querySelector('#interaction') && !d.querySelector('#permission-mode')?.disabled`,
        ),
      );
      await expect(stat(extensionFile)).rejects.toMatchObject({ code: "ENOENT" });
      await send(ui, "E2E 权限 extension 批准");
      await approval(ui, "fixture_permission_tool");
      await ui.click("#tool-allow");
      await settled(ui);
      expect(await readFile(extensionFile, "utf8")).toBe("extension executed\n");
    });
    await step("批准同批第一个工具后停止，不启动已批准但尚未执行的命令", async () => {
      await send(ui, "E2E 权限 batch");
      await approval(ui, "bash");
      await ui.click("#tool-allow");
      await approval(ui, "fixture_permission_tool");
      await ui.click("#stop");
      await until("批次已停止", () =>
        ui.view(
          `!d.querySelector('#interaction') && !d.querySelector('#permission-mode')?.disabled`,
        ),
      );
      await expect(stat(join(desktop.workspace, "batch-result.txt"))).rejects.toMatchObject({
        code: "ENOENT",
      });
    });
    await step("批准外层扩展工具后，嵌套 bash 仍须单独批准", async () => {
      await send(ui, "E2E 权限 nested");
      await approval(ui, "fixture_nested_tool");
      await ui.click("#tool-allow");
      await approval(ui, "bash");
      await expect(stat(join(desktop.workspace, "nested-result.txt"))).rejects.toMatchObject({
        code: "ENOENT",
      });
      await ui.click("#tool-deny");
      await settled(ui, "error");
      expect(
        await ui.view(
          `[...d.querySelectorAll('.tool')].find(el => el.querySelector('summary')?.textContent.includes('fixture_nested_tool'))?.querySelector('[data-status]')?.dataset.status`,
        ),
      ).toBe("done");
      await expect(stat(join(desktop.workspace, "nested-result.txt"))).rejects.toMatchObject({
        code: "ENOENT",
      });
    });
  },
  options,
);

scenario(
  "E2E-27",
  "只读阻止改动，自动执行不弹审批，切换和重载保留会话与选择",
  async ({ ui, desktop, step, directory, artifacts }) => {
    const id = await ui.view<string>(`d.querySelector('#session')?.dataset.sessionId`);
    await step("权限菜单标出当前模式，方向键浏览后可取消", async () => {
      await ui.click("#permission-mode");
      await until("确认项获得焦点", () =>
        ui.view(`d.activeElement.matches('[role="menuitemradio"][aria-checked="true"]')`),
      );
      artifacts.push(
        await desktop.screenshot(directory, "permission-menu.png", await ui.sidebarBounds()),
      );
      await ui.arrowDown();
      expect(await ui.view(`d.activeElement.dataset.mode`)).toBe("auto");
      await ui.escape();
      expect(await ui.view(`d.activeElement.id`)).toBe("permission-mode");
      expect(await ui.view(`d.querySelector('#permission-applied').dataset.mode`)).toBe("confirm");
    });
    await step("空会话切换仍保留身份，只读工具正常读取", async () => {
      await mode(ui, "read_only", id);
      await send(ui, "E2E 权限 read");
      await settled(ui);
    });
    await step("只读阻止 edit、bash 和第三方工具", async () => {
      for (const prompt of ["E2E 修改文件", "E2E 权限 bash", "E2E 权限 extension"]) {
        await send(ui, prompt);
        await settled(ui, "error");
      }
      expect(await readFile(join(desktop.workspace, "fixture.txt"), "utf8")).toBe(
        `${originalText}\n`,
      );
      await expect(stat(join(desktop.workspace, "command-result.txt"))).rejects.toMatchObject({
        code: "ENOENT",
      });
      await expect(stat(join(desktop.workspace, "extension-result.txt"))).rejects.toMatchObject({
        code: "ENOENT",
      });
    });
    await step("自动执行文件、Shell 与扩展工具", async () => {
      await mode(ui, "auto", id);
      for (const prompt of ["E2E 修改文件", "E2E 权限 bash", "E2E 权限 extension"]) {
        await send(ui, prompt);
        await settled(ui);
      }
      expect(await readFile(join(desktop.workspace, "fixture.txt"), "utf8")).toBe(
        `${editedText}\n`,
      );
      expect(await readFile(join(desktop.workspace, "command-result.txt"), "utf8")).toBe(
        "command executed",
      );
      expect(await readFile(join(desktop.workspace, "extension-result.txt"), "utf8")).toBe(
        "extension executed\n",
      );
    });
    await step("重载仍用自动模式，历史与会话身份保留，再切回确认", async () => {
      await ui.reloadWindow();
      await ui.attachSidebar();
      await until("恢复模式和原会话", () =>
        ui.view(
          `d.querySelector('#permission-applied')?.dataset.mode === 'auto' && d.querySelector('#session')?.dataset.sessionId === ${JSON.stringify(id)}`,
        ),
      );
      expect(await ui.view(`d.querySelector('#entries')?.textContent`)).toContain(
        "E2E 权限 extension",
      );
      await mode(ui, "confirm", id);
    });
  },
  options,
);
