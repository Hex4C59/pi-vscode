// 权限桌面用例：通过真实 Pi 检查批准前无副作用、三种模式和会话接续。
import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { expect } from "vitest";

import { until } from "./cdp";
import { approvalScenario, scenario } from "./scenario";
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

approvalScenario(
  "E2E-26",
  "确认模式下拒绝、批准与停止 Shell 和第三方工具，嵌套调用再次确认",
  async ({ ui, desktop, step }) => {
    const commandFile = join(desktop.workspace, "command-result.txt");
    const extensionFile = join(desktop.workspace, "extension-result.txt");
    await step("默认确认模式，拒绝命令不产生副作用", async () => {
      expect(await ui.view(`d.querySelector('#permission-mode')?.textContent.trim()`)).toBe("ask");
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
  "使用 Pi 插件的真实候选并保留草稿",
  async ({ ui, desktop, artifacts, directory }) => {
    const real = Boolean(process.env.PI_E2E_PERMISSIONS_PACKAGE);
    const expected = real ? "learner" : "review-next";
    const draft = "等待权限选择的草稿";
    const id = (await ui.session()).id;
    await ui.replaceDraft(draft);
    await ui.resizeSidebar(400);
    await ui.click("#permission-mode");
    await until("Pi 返回权限候选", () =>
      ui.view(`!!d.querySelector('#permission-menu:popover-open button[data-mode="${expected}"]')`),
    );
    expect(
      await ui.view(`d.querySelector('#permission-menu [aria-checked="true"]')?.dataset.mode`),
    ).toBe("ask");
    expect(
      await ui.view(
        `(() => { const box=d.querySelector("#permission-menu").getBoundingClientRect(); return box.left>=0 && box.top>=0 && box.right<=d.defaultView.innerWidth && box.bottom<=d.querySelector("#permission-mode").getBoundingClientRect().top; })()`,
      ),
    ).toBe(true);
    artifacts.push(
      await desktop.screenshot(directory, "permission-options.png", await ui.sidebarBounds()),
    );
    await ui.arrowDown();
    await ui.escape();
    await until("Pi 已取消选择并恢复入口", () =>
      ui.view(
        "!d.querySelector('#permission-menu') && !!d.querySelector('#permission-mode:enabled')",
      ),
    );
    await ui.click("#permission-mode");
    await ui.click(`#permission-menu button[data-mode="${expected}"]`);
    await until("Pi 确认当前权限", () =>
      ui.view(
        `d.querySelector('#permission-mode')?.textContent.trim()===${JSON.stringify(expected)}`,
      ),
    );
    expect((await ui.session()).id).toBe(id);
    expect(await ui.view("d.querySelector('#prompt').value")).toBe(draft);
  },
  {
    desktop: () => ({
      prepare: async ({ agentDir }) => {
        const file = join(agentDir, "settings.json");
        const settings = JSON.parse(await readFile(file, "utf8"));
        const pkg = process.env.PI_E2E_PERMISSIONS_PACKAGE;
        await writeFile(
          file,
          JSON.stringify({
            ...settings,
            ...(pkg
              ? { packages: [pkg] }
              : { extensions: [resolve("tests/fixtures/permissionsCommand.ts")] }),
          }),
        );
      },
    }),
  },
);
