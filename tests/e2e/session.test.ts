// 桌面用例：窗口重载后的会话恢复、空会话身份和原文件缺失说明。
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "vitest";
import { finalText } from "../fixtures/fake-model-server";
import { cancelSwitchLog, cancelSwitchMarker } from "../fixtures/session-core/cancelSwitch";
import { switchCommand } from "../fixtures/session-core/switchSession";
import { until } from "./cdp";
import { listPiSessions, sessionFiles } from "./piSessions";
import { approvalScenario, scenario } from "./scenario";

type Ui = Parameters<Parameters<typeof scenario>[2]>[0]["ui"];

async function sendPrompt(ui: Ui, text: string) {
  await until("回到可发送状态", () => ui.view(`!d.querySelector('#new-session')?.disabled`));
  const before = await ui.view<number>(`d.querySelectorAll('.assistant').length`);
  await ui.click("#prompt");
  await ui.type(text);
  await ui.enter();
  await until("提问进入记录", () =>
    ui.view(`d.querySelector('#entries')?.textContent.includes(${JSON.stringify(text)})`),
  );
  await until("回复结束并回到空闲", () =>
    ui.view(
      `d.querySelectorAll('.assistant').length > ${before} && !d.querySelector('#new-session')?.disabled && d.querySelector('.assistant')?.textContent.includes(${JSON.stringify(finalText)})`,
    ),
  );
}

async function sessionId(ui: Ui) {
  await until("侧栏显示会话标识", async () => Boolean((await ui.session()).id));
  return (await ui.session()).id;
}

scenario("E2E-04", "窗口重载恢复当前会话与空会话身份", async ({ ui, desktop, step }) => {
  let firstId = "";
  let firstPath = "";
  let firstCount = 0;

  await step("发送提问并记录当前会话文件", async () => {
    await sendPrompt(ui, "E2E 持久会话");
    firstId = await sessionId(ui);
    const sessions = await listPiSessions(desktop);
    const current = sessions.find((session) => session.id === firstId);
    expect(current, JSON.stringify(sessions)).toBeTruthy();
    firstPath = current!.path;
    firstCount = (await sessionFiles(desktop)).length;
  });

  await step("重载窗口并确认同一文件和同一历史", async () => {
    await ui.reloadWindow();
    await ui.openSidebar();
    await until("重载后仍显示同一会话", async () => (await ui.session()).id === firstId);
    expect(await ui.view(`d.querySelector('#entries')?.textContent`)).toContain("E2E 持久会话");
    expect(await ui.view(`d.querySelector('#entries')?.textContent`)).toContain(finalText);
    const sessions = await listPiSessions(desktop);
    expect(sessions.find((session) => session.id === firstId)?.path).toBe(firstPath);
    expect(await sessionFiles(desktop)).toHaveLength(firstCount);
  });

  await step("重载后继续写入同一会话文件", async () => {
    await sendPrompt(ui, "E2E 重载之后");
    const sessions = await listPiSessions(desktop);
    expect(sessions.find((session) => session.id === firstId)?.path).toBe(firstPath);
    expect(await readFile(firstPath, "utf8")).toContain("E2E 重载之后");
  });

  await step("新建空会话后重载仍保持自己的身份", async () => {
    const beforeNew = await ui.session();
    await ui.click("#new-session");
    await until("新建后会话 ID 改变且历史为空", async () => {
      const current = await ui.session();
      return (
        current.id !== beforeNew.id &&
        (await ui.view(`d.querySelector('#entries')?.children.length === 0`))
      );
    });
    const emptyId = await sessionId(ui);
    expect(emptyId).not.toBe(firstId);

    await ui.reloadWindow();
    await ui.openSidebar();
    await until("空会话重载后仍是同一 ID", async () => (await ui.session()).id === emptyId);
    expect(await ui.view(`d.querySelector('#entries')?.children.length === 0`)).toBe(true);

    await sendPrompt(ui, "E2E 空会话之后");
    const sessions = await listPiSessions(desktop);
    const empty = sessions.find((session) => session.id === emptyId);
    expect(empty, JSON.stringify(sessions)).toBeTruthy();
    expect(empty!.path).not.toBe(firstPath);
    expect(await readFile(empty!.path, "utf8")).toContain("E2E 空会话之后");
  });
});

scenario(
  "E2E-38",
  "欢迎页点加号后可立即在当前空会话输入，更多菜单可以单独新建",
  async ({ ui, directory, artifacts, step }) => {
    const draft = "E2E 就绪空会话的草稿";
    const id = await sessionId(ui);
    await step("测量从点击加号到 Pi 确认可发送的耗时", async () => {
      await ui.replaceDraft("@fixture");
      await ui.click("#file-candidates [role=option]", "fixture.txt");
      await ui.replaceDraft(draft);
      await ui.view(`(() => {
      const win = d.defaultView;
      d.querySelector('#new-session').addEventListener('click', () => {
        const started = win.performance.now();
        let working = false;
        function receive({data}) {
          if (!['snapshot','status'].includes(data?.type)) return;
          if (data.status.phase === 'working') working = true;
          if (working && data.status.phase === 'idle') {
            win.removeEventListener('message', receive);
            win.requestAnimationFrame(() => { win.blankLatency = {ms: win.performance.now()-started, sameId:data.status.session.id===${JSON.stringify(id)}}; });
          }
        }
        win.addEventListener('message', receive);
      }, {once:true,capture:true}); return true;
    })()`);
      await ui.click("#new-session");
      await until("宿主确认会话就绪", () => ui.view("!!d.defaultView.blankLatency"));
      const latency = await ui.view<{ ms: number; sameId: boolean }>("d.defaultView.blankLatency");
      await writeFile(join(directory, "latency.json"), JSON.stringify(latency, null, 2));
      artifacts.push("latency.json");
      expect(latency.sameId).toBe(true);
      expect(await ui.view("d.activeElement?.id")).toBe("prompt");
      expect(await ui.view("d.querySelector('#prompt').value")).toBe(draft);
      expect(await ui.view("!!d.querySelector('#send:enabled')")).toBe(true);
      expect(await ui.view(`d.querySelector('#references [data-kind="file"]')?.dataset.path`)).toBe(
        "fixture.txt",
      );
      await ui.click("#send");
      await until("草稿写入当前会话", () =>
        ui.view(
          `d.querySelector('.assistant')?.textContent.includes(${JSON.stringify(finalText)})`,
        ),
      );
      expect(await sessionId(ui)).toBe(id);
    });
    await step("已有对话和显式新建均获得独立 ID", async () => {
      await until("允许管理会话", () => ui.view("!!d.querySelector('#new-session:enabled')"));
      await ui.click("#new-session");
      await until(
        "创建第一个独立会话",
        async () =>
          (await ui.session()).id !== id &&
          (await ui.view("!!d.querySelector('#new-session:enabled')")),
      );
      const empty = await sessionId(ui);
      await ui.click("#session-more");
      await ui.click("#new-session-separate");
      await until(
        "从空白会话创建第二个独立会话",
        async () =>
          (await ui.session()).id !== empty &&
          (await ui.view("!!d.querySelector('#new-session:enabled')")),
      );
    });
  },
);

scenario("E2E-11", "原会话文件缺失时接续最近会话并给出说明", async ({ ui, desktop, step }) => {
  let removedPath = "";
  let notices: Awaited<ReturnType<Ui["recordNotifications"]>> | undefined;

  await step("发送提问并删除当前会话文件", async () => {
    await sendPrompt(ui, "E2E 文件将删除");
    const id = await sessionId(ui);
    const sessions = await listPiSessions(desktop);
    const current = sessions.find((session) => session.id === id);
    expect(current, JSON.stringify(sessions)).toBeTruthy();
    removedPath = current!.path;
    notices = await ui.recordNotifications();
    await rm(removedPath);
  });

  await step("重载后说明原会话不可用并继续提问", async () => {
    await ui.reloadWindow();
    await ui.openSidebar();
    const id = await sessionId(ui);
    await until("显示原会话不可用的说明", () =>
      ui.view(`d.querySelector('#entries')?.textContent.includes('原会话文件不可用')`),
    );
    await sendPrompt(ui, "E2E 文件缺失之后");
    const sessions = await listPiSessions(desktop);
    const current = sessions.find((session) => session.id === id);
    expect(current, JSON.stringify(sessions)).toBeTruthy();
    expect(current!.path).not.toBe(removedPath);
    expect(await readFile(current!.path, "utf8")).toContain("E2E 文件缺失之后");
    const added = await notices!.stop();
    expect(added.filter((notification) => notification.severity === "error")).toEqual([]);
  });
});

scenario(
  "E2E-05",
  "新窗口的欢迎页只保留图标标题，从顶栏恢复旧会话",
  async ({ ui, desktop, directory, artifacts, step }) => {
    let firstId = "";
    let firstPath = "";

    await step("宽栏和窄栏中的欢迎页居中，且没有历史和示例按钮", async () => {
      for (const width of [280, 540]) {
        await ui.resizeSidebar(width);
        const offset = await ui.view<number>(`(() => {
        const mark = d.querySelector('#empty .welcome-mark').getBoundingClientRect();
        const log = d.querySelector('#conversation').getBoundingClientRect();
        return Math.abs(mark.left + mark.width / 2 - log.left - log.width / 2);
      })()`);
        expect(offset, `欢迎图标距 ${width}px 记录区中线`).toBeLessThanOrEqual(1);
        expect(await ui.view(`d.querySelector('#empty')?.innerText.trim()`)).toBe(
          "你想在这个项目里做什么？",
        );
        expect(
          await ui.view(
            `d.querySelector('#welcome-history') === null && d.querySelector('#welcome-example') === null`,
          ),
        ).toBe(true);
        artifacts.push(
          await desktop.screenshot(directory, `welcome-${width}.png`, await ui.sidebarBounds()),
        );
      }
    });

    await step("在会话 A 留下记录并新建空会话", async () => {
      await sendPrompt(ui, "E2E 会话 A");
      firstId = await sessionId(ui);
      const sessions = await listPiSessions(desktop);
      const current = sessions.find((session) => session.id === firstId);
      expect(current, JSON.stringify(sessions)).toBeTruthy();
      firstPath = current!.path;

      await ui.click("#new-session");
      await until("新会话 ID 改变且历史为空", async () => {
        const current = await ui.session();
        return (
          current.id !== firstId &&
          (await ui.view(`d.querySelector('#entries')?.children.length === 0`))
        );
      });
    });

    await step("从顶栏会话按钮选回会话 A 并继续写入", async () => {
      await until("顶栏会话按钮可用", () =>
        ui.view("d.querySelector('#session:enabled')?.checkVisibility()"),
      );
      await ui.openSessionPicker();
      const items = await ui.quickPickItems();
      expect(
        items.some((item) => item.label === "E2E 会话 A"),
        JSON.stringify(items),
      ).toBe(true);
      await ui.selectQuickPick("E2E 会话 A");
      await until("侧栏切回会话 A", async () => (await ui.session()).id === firstId);
      expect(await ui.view(`d.querySelector('#entries')?.textContent`)).toContain("E2E 会话 A");
      const sessions = await listPiSessions(desktop);
      expect(sessions.find((session) => session.id === firstId)?.path).toBe(firstPath);
      await sendPrompt(ui, "E2E 恢复后继续");
      expect(await readFile(firstPath, "utf8")).toContain("E2E 恢复后继续");
    });
  },
);

scenario("E2E-06", "切换会话后只显示目标记录并写入目标文件", async ({ ui, desktop, step }) => {
  let aId = "";
  let aPath = "";
  let bId = "";
  let bPath = "";

  await step("准备两条历史不同的会话 A 和 B", async () => {
    await sendPrompt(ui, "E2E 会话 A");
    aId = await sessionId(ui);
    const sessionsA = await listPiSessions(desktop);
    const a = sessionsA.find((session) => session.id === aId);
    expect(a, JSON.stringify(sessionsA)).toBeTruthy();
    aPath = a!.path;

    await ui.click("#new-session");
    await until("进入新的空会话", async () => (await ui.session()).id !== aId);
    await sendPrompt(ui, "E2E 会话 B");
    bId = await sessionId(ui);
    const sessionsB = await listPiSessions(desktop);
    const b = sessionsB.find((session) => session.id === bId);
    expect(b, JSON.stringify(sessionsB)).toBeTruthy();
    bPath = b!.path;
    expect(await ui.view(`d.querySelector('#entries')?.textContent`)).toContain("E2E 会话 B");
  });

  await step("切到 A 并确认历史和写入目标", async () => {
    await ui.openSessionPicker();
    const items = await ui.quickPickItems();
    expect(
      items.some((item) => item.label === "E2E 会话 A"),
      JSON.stringify(items),
    ).toBe(true);
    await ui.selectQuickPick("E2E 会话 A");
    await until("侧栏切回会话 A", async () => (await ui.session()).id === aId);
    const entries = await ui.view<string>(`d.querySelector('#entries')?.textContent ?? ''`);
    expect(entries).toContain("E2E 会话 A");
    expect(entries).not.toContain("E2E 会话 B");
    const sessions = await listPiSessions(desktop);
    expect(sessions.find((session) => session.id === aId)?.path).toBe(aPath);

    const bBefore = await readFile(bPath, "utf8");
    await sendPrompt(ui, "E2E 切换后写入 A");
    expect(await readFile(aPath, "utf8")).toContain("E2E 切换后写入 A");
    expect(await readFile(bPath, "utf8")).toBe(bBefore);
    expect(bId).not.toBe(aId);
  });
});

async function installProjectExtension(
  workspace: string,
  agentDir: string,
  source: string,
  target: string,
) {
  const extensions = join(workspace, ".pi", "extensions");
  const settingsPath = join(agentDir, "settings.json");
  const settings = JSON.parse(await readFile(settingsPath, "utf8"));
  await mkdir(extensions, { recursive: true });
  await Promise.all([
    copyFile(source, join(extensions, target)),
    writeFile(settingsPath, JSON.stringify({ ...settings, defaultProjectTrust: "always" })),
  ]);
}

scenario(
  "E2E-07",
  "Pi 扩展取消切换时保留会话 B",
  async ({ ui, desktop, step }) => {
    let aId = "";
    let aPath = "";
    let bId = "";
    let bPath = "";
    let notices: Awaited<ReturnType<Ui["recordNotifications"]>> | undefined;

    await step("准备 A、B 两条会话并放入取消标记", async () => {
      await sendPrompt(ui, "E2E 取消 A");
      aId = await sessionId(ui);
      const sessionsA = await listPiSessions(desktop);
      const a = sessionsA.find((session) => session.id === aId);
      expect(a, JSON.stringify(sessionsA)).toBeTruthy();
      aPath = a!.path;

      await ui.click("#new-session");
      await until("进入新的空会话", async () => (await ui.session()).id !== aId);
      await sendPrompt(ui, "E2E 取消 B");
      bId = await sessionId(ui);
      const sessionsB = await listPiSessions(desktop);
      const b = sessionsB.find((session) => session.id === bId);
      expect(b, JSON.stringify(sessionsB)).toBeTruthy();
      bPath = b!.path;
      await writeFile(join(desktop.workspace, cancelSwitchMarker), "");
      notices = await ui.recordNotifications();
    });

    await step("选择 A 时被扩展取消，仍保留 B 并继续写入 B", async () => {
      await ui.openSessionPicker();
      await ui.selectQuickPick("E2E 取消 A");
      await until("取消扩展记录了 resume", async () => {
        const log = await readFile(join(desktop.workspace, cancelSwitchLog), "utf8").catch(
          () => "",
        );
        return log.includes('"reason":"resume"');
      });
      expect((await ui.session()).id).toBe(bId);
      const entries = await ui.view<string>(`d.querySelector('#entries')?.textContent ?? ''`);
      expect(entries).toContain("E2E 取消 B");
      expect(entries).not.toContain("E2E 取消 A");
      const sessions = await listPiSessions(desktop);
      expect(sessions.find((session) => session.id === bId)?.path).toBe(bPath);

      const aBefore = await readFile(aPath, "utf8");
      await sendPrompt(ui, "E2E 取消后写入 B");
      expect(await readFile(bPath, "utf8")).toContain("E2E 取消后写入 B");
      expect(await readFile(aPath, "utf8")).toBe(aBefore);
      const added = await notices!.stop();
      expect(added.filter((notification) => notification.severity === "error")).toEqual([]);
    });
  },
  {
    desktop: () => ({
      async prepare({ workspace, agentDir }) {
        await installProjectExtension(
          workspace,
          agentDir,
          "tests/fixtures/session-core/cancelSwitch.ts",
          "cancelSwitch.ts",
        );
      },
    }),
  },
);

approvalScenario(
  "E2E-35",
  "新建等待期间可写草稿和返回，确认后底部控件可操作",
  async ({ ui, desktop, directory, artifacts, step }) => {
    const hold = join(desktop.workspace, "hold-new-session");
    const entered = join(desktop.workspace, "new-session-requested");
    await sendPrompt(ui, "等待测试的原会话");
    const original = await sessionId(ui);
    const draft = "给新会话的草稿";
    async function startWaiting() {
      await writeFile(hold, "hold");
      await ui.click("#new-session");
      await until(
        "Pi 收到新建请求",
        async () => (await readFile(entered, "utf8").catch(() => "")) === "ready",
      );
    }
    try {
      await step("新建未确认时提示等待，允许写草稿", async () => {
        await startWaiting();
        expect(
          await ui.view(
            "d.querySelector('#model-effort-trigger').disabled && d.querySelector('#permission-mode').disabled",
          ),
        ).toBe(true);
        await ui.replaceDraft(draft);
        expect(await ui.view("d.querySelector('#send').disabled")).toBe(true);
        expect(
          await ui.view("d.querySelector('#session-creating')?.checkVisibility() ?? false"),
        ).toBe(true);
        artifacts.push(
          await desktop.screenshot(directory, "creating.png", await ui.sidebarBounds()),
        );
      });
      await step("等待中返回原会话，草稿和输入区恢复", async () => {
        await ui.click("#return-to-session");
        await until(
          "原会话可操作",
          async () =>
            (await ui.session()).id === original &&
            (await ui.view(
              "!!d.querySelector('#send:enabled') && !d.querySelector('#session-creating')",
            )),
        );
        expect(await ui.view("d.querySelector('#prompt').value")).toBe(draft);
        await rm(entered);
      });
      await step("Pi 确认后可点开上下文、模型和权限菜单，再发送草稿", async () => {
        await startWaiting();
        await rm(hold);
        await until(
          "新会话就绪",
          async () =>
            (await ui.session()).id !== original &&
            (await ui.view("!!d.querySelector('#send:enabled')")),
        );
        for (const [button, panel] of [
          ["context-toggle", "context-options"],
          ["model-effort-trigger", "model-popover"],
        ]) {
          await ui.click(`#${button}`);
          await until(`${button} 打开`, () =>
            ui.view(`d.querySelector('#${panel}').matches(':popover-open')`),
          );
          await ui.escape();
          await until(`${button} 关闭`, () =>
            ui.view(`!d.querySelector('#${panel}').matches(':popover-open')`),
          );
        }
        await ui.click("#permission-mode");
        await until("权限菜单打开", () =>
          ui.view("!!d.querySelector('#permission-menu:popover-open')"),
        );
        await ui.escape();
        expect(await ui.view("d.querySelector('#prompt').value")).toBe(draft);
        await ui.click("#send");
        await until("新会话收到测试模型的回复", () =>
          ui.view(
            `d.querySelector('.assistant')?.textContent.includes(${JSON.stringify(finalText)})`,
          ),
        );
      });
    } finally {
      await rm(hold, { force: true });
    }
  },
  {
    desktop: () => ({
      async prepare({ workspace, agentDir }) {
        await installProjectExtension(
          workspace,
          agentDir,
          "tests/fixtures/session-core/holdNewSession.ts",
          "holdNewSession.ts",
        );
      },
    }),
  },
);

scenario(
  "AUTO-TITLE",
  "首轮结束后侧栏同步插件生成的标题",
  async ({ ui, desktop }) => {
    const id = await sessionId(ui);
    await sendPrompt(ui, "你好");
    await until("Pi 已保存后台生成的名称", async () =>
      (await listPiSessions(desktop)).some(
        (session) => session.id === id && session.name === "首轮问候",
      ),
    );
    await until("侧栏自动更新当前会话标题", async () =>
      (await ui.session()).text.includes("首轮问候"),
    );
    expect((await ui.session()).id).toBe(id);
  },
  {
    desktop: () => ({
      prepare: async ({ agentDir }) => {
        const dir = join(agentDir, "extensions");
        await mkdir(dir, { recursive: true });
        await copyFile("tests/fixtures/session-core/autoTitle.ts", join(dir, "autoTitle.ts"));
      },
    }),
  },
);

scenario("E2E-08", "改名同步标题、选择器和会话文件", async ({ ui, desktop, step }) => {
  let id = "";
  let path = "";
  let contentBefore = "";

  await step("给会话改名并核对三处记录", async () => {
    await sendPrompt(ui, "E2E 改名会话");
    id = await sessionId(ui);
    const sessions = await listPiSessions(desktop);
    const current = sessions.find((session) => session.id === id);
    expect(current, JSON.stringify(sessions)).toBeTruthy();
    path = current!.path;
    contentBefore = await readFile(path, "utf8");

    await ui.click("#session-more");
    await ui.click("#rename-session");
    await ui.type("会话-002");
    await ui.enter();
    await until("标题更新为新名称", async () => (await ui.session()).name === "会话-002");
    expect((await ui.session()).text).toContain("会话-002");
    expect((await ui.session()).id).toBe(id);

    await ui.openSessionPicker();
    const items = await ui.quickPickItems();
    expect(
      items.some((item) => item.label === "会话-002"),
      JSON.stringify(items),
    ).toBe(true);
    await ui.selectQuickPick("会话-002");
    await until("选择当前会话后回到空闲", () => ui.view(`!d.querySelector('#session')?.disabled`));

    const records = (await readFile(path, "utf8"))
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { type?: string; name?: string });
    expect(records).toContainEqual(
      expect.objectContaining({ type: "session_info", name: "会话-002" }),
    );
    const afterSessions = await listPiSessions(desktop);
    expect(afterSessions.find((session) => session.id === id)?.path).toBe(path);
  });

  await step("取消输入不改变标题和会话文件", async () => {
    const before = await ui.session();
    const fileBefore = await readFile(path, "utf8");
    await ui.click("#session-more");
    await ui.click("#rename-session");
    await ui.type("不会被提交");
    await ui.escape();
    await until("原位改名关闭", () => ui.view("!d.querySelector('#rename-title')"));
    expect(await ui.session()).toMatchObject({ id: before.id, name: before.name });
    expect(await readFile(path, "utf8")).toBe(fileBefore);
  });

  await step("提交空名称被校验拦截", async () => {
    const before = await ui.session();
    const fileBefore = await readFile(path, "utf8");
    await ui.click("#session-more");
    await ui.click("#rename-session");
    await ui.type(" ");
    await ui.enter();
    expect(await ui.view("d.querySelector('#rename-save')?.disabled")).toBe(true);
    expect(await ui.session()).toMatchObject({ id: before.id, name: before.name });
    expect(await readFile(path, "utf8")).toBe(fileBefore);
    await ui.escape();
    await until("输入框关闭", () => ui.view("!d.querySelector('#rename-title')"));
    expect(contentBefore).not.toHaveLength(0);
  });
});

scenario(
  "E2E-09",
  "Pi 扩展命令切换后侧栏跟随目标会话",
  async ({ ui, desktop, step }) => {
    let aId = "";
    let aPath = "";
    let bPath = "";
    let bBefore = "";

    await step("准备 A、B 两条会话并运行扩展切换命令", async () => {
      await sendPrompt(ui, "E2E 命令 A");
      aId = await sessionId(ui);
      const sessionsA = await listPiSessions(desktop);
      const a = sessionsA.find((session) => session.id === aId);
      expect(a, JSON.stringify(sessionsA)).toBeTruthy();
      aPath = a!.path;

      await ui.click("#new-session");
      await until("进入新的空会话", async () => (await ui.session()).id !== aId);
      await sendPrompt(ui, "E2E 命令 B");
      const bId = await sessionId(ui);
      const sessionsB = await listPiSessions(desktop);
      const b = sessionsB.find((session) => session.id === bId);
      expect(b, JSON.stringify(sessionsB)).toBeTruthy();
      bPath = b!.path;
      bBefore = await readFile(bPath, "utf8");

      await ui.chooseContextTool("#command");
      await until("命令选择器打开", ui.quickPickOpen);
      await ui.filterQuickPick(switchCommand);
      await ui.selectQuickPick(switchCommand);
      await until("命令名填入草稿", () =>
        ui.view(`d.querySelector('#prompt')?.value === ${JSON.stringify(`/${switchCommand}`)}`),
      );
      await ui.click("#prompt");
      await ui.enter();
      await until("命令结算后侧栏跟随 A", async () => (await ui.session()).id === aId);
    });

    await step("确认历史和写入目标都切换到 A", async () => {
      const entries = await ui.view<string>(`d.querySelector('#entries')?.textContent ?? ''`);
      expect(entries).toContain("E2E 命令 A");
      expect(entries).not.toContain("E2E 命令 B");
      const sessions = await listPiSessions(desktop);
      expect(sessions.find((session) => session.id === aId)?.path).toBe(aPath);
      await sendPrompt(ui, "E2E 命令切换后写入 A");
      expect(await readFile(aPath, "utf8")).toContain("E2E 命令切换后写入 A");
      expect(await readFile(bPath, "utf8")).toBe(bBefore);
    });
  },
  {
    desktop: () => ({
      async prepare({ workspace, agentDir }) {
        await installProjectExtension(
          workspace,
          agentDir,
          "tests/fixtures/session-core/switchSession.ts",
          "switchSession.ts",
        );
      },
    }),
  },
);
