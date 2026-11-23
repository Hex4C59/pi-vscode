// 工作台操作：集中定位 VS Code 界面，用键盘和鼠标完成用户动作。
import { until, type Cdp } from "./cdp";

const secondary = ".part.auxiliarybar";
const quickInput = ".quick-input-widget";
const terminalRows = ".xterm-screen .xterm-rows";
const notificationCenter = ".notifications-center";
const notificationItem = `${notificationCenter} .notification-list-item`;
const expandIcon = ".action-label.codicon-notifications-expand";
const modifier = process.platform === "darwin" ? 4 : 2;

/** Quick Pick 一行里的三个展示字段，来源 detail 在第二行。 */
export type QuickPickItem = {
  label: string;
  description: string;
  detail: string;
};

/** 通知中心一条通知的级别、来源和文本。 */
export type WorkbenchNotification = {
  severity: "info" | "warning" | "error";
  /** 展开后才有的来源名称，比如 Pi 或 Extension Host。 */
  source: string;
  message: string;
};

/** 侧栏顶部显示的会话标题、标识和可见文本。 */
export type SessionView = {
  text: string;
  id: string;
  name: string;
};

/** 侧栏发出的提问结果，用来确认下一条提问已被接受。 */
export type PromptResult = { accepted: boolean };

// 同一条通知可能出现多次，按级别、来源和文本归并后再算新增条数。
function countNotifications(list: WorkbenchNotification[]) {
  const counts = new Map<string, { notification: WorkbenchNotification; count: number }>();
  for (const notification of list) {
    const key = JSON.stringify([notification.severity, notification.source, notification.message]);
    const seen = counts.get(key);
    if (seen) seen.count += 1;
    else counts.set(key, { notification, count: 1 });
  }
  return counts;
}

export function workbench(cdp: Cdp, page: string) {
  let pane: { sessionId: string } | undefined;
  const main = <T>(expression: string) => cdp.read<T>(page, expression);
  const paneSession = () => {
    if (!pane) throw new Error("侧栏尚未附着");
    return pane.sessionId;
  };
  const view = <T>(expression: string) =>
    cdp.read<T>(
      paneSession(),
      `(() => {
    const d = document.querySelector('#active-frame')?.contentDocument ?? document;
    return (${expression});
  })()`,
    );

  async function key(
    key: string,
    code: string,
    windowsVirtualKeyCode: number,
    modifiers = 0,
    session = page,
  ) {
    const args = { key, code, windowsVirtualKeyCode, modifiers };
    await cdp.command("Input.dispatchKeyEvent", { ...args, type: "rawKeyDown" }, session);
    await cdp.command("Input.dispatchKeyEvent", { ...args, type: "keyUp" }, session);
  }

  async function mouse(x: number, y: number, session = page) {
    const point = { x, y, button: "left", clickCount: 1 };
    await cdp.command("Input.dispatchMouseEvent", { type: "mousePressed", ...point }, session);
    await cdp.command("Input.dispatchMouseEvent", { type: "mouseReleased", ...point }, session);
  }

  async function quickPick(text: string, query = text) {
    await openQuickPick(query);
    await chooseQuickPick(text);
  }

  async function openQuickPick(query: string) {
    await until("工作台就绪", () => main(`!!document.querySelector('.monaco-workbench')`));
    const editor = await main<{ x: number; y: number }>(`(() => {
      const box = document.querySelector('.part.editor').getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + 8 };
    })()`);
    await mouse(editor.x, editor.y);
    await key("p", "KeyP", 80, modifier | 8);
    await until("选择框打开", () =>
      main(`document.querySelector('${quickInput}')?.checkVisibility()`),
    );
    if (query) await cdp.command("Input.insertText", { text: query }, page);
  }

  // 命令面板和侧栏选择器都用 Quick Pick 渲染，label 在 .label-name 里；
  // 行文本会把 label、description 拼成同一行，不能按首行整串匹配。
  async function chooseQuickPick(text: string) {
    const command = await until(`找到 ${text}`, () =>
      main<{ x: number; y: number } | undefined>(`(() => {
        const row = [...document.querySelectorAll('${quickInput} .monaco-list-row')]
          .find(item => item.querySelector('.label-name')?.textContent?.trim() === ${JSON.stringify(text)});
        if (!row?.checkVisibility()) return;
        const box = row.getBoundingClientRect();
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      })()`),
    );
    await mouse(command.x, command.y);
  }

  /** 打开并连接侧栏页面，供模型尚未就绪时检查启动状态。 */
  async function showSidebar() {
    const visible = () =>
      main<boolean>(`(() => {
        const bar = document.querySelector('${secondary}');
        return Boolean(bar?.checkVisibility() && bar.innerText.split('\\n').some(line => line.trim().toLowerCase() === 'pi'));
      })()`);
    // 窗口重载后侧栏可能已经恢复，命令面板此时不一定会打开。
    if (!(await visible())) await quickPick("Pi: 打开侧栏");
    await until("Pi 位于辅助侧栏", visible);
    pane = await cdp.attach(
      "Pi Webview",
      (target) =>
        target.url.includes("vscode-webview") && target.url.includes("extensionId=local.pi-vscode"),
    );
  }

  /** 重新附着工作台，供窗口重载后继续读页面。 */
  async function attachWorkbench() {
    const attached = await cdp.attach(
      "VS Code 工作台",
      (target) => target.type === "page" && target.url.includes("workbench"),
    );
    page = attached.sessionId;
    await until(
      "工作台重载完成",
      () => main(`!!document.querySelector('.monaco-workbench')`),
      20_000,
    );
  }

  /** 执行窗口重载并重新附着，收起侧栏不能代替这一步。 */
  async function reloadWindow() {
    await quickPick("Developer: Reload Window", "Reload Window");
    // 旧页面会话在导航时失效，等扩展宿主和渲染页面重新出现后再继续。
    await new Promise((resolve) => setTimeout(resolve, 500));
    if (pane) {
      await cdp
        .command("Target.detachFromTarget", { sessionId: pane.sessionId })
        .catch(() => undefined);
      pane = undefined;
    }
    await attachWorkbench();
  }

  /** 读取当前会话的标题、ID 和按钮文本。 */
  function session() {
    return view<SessionView>(`(() => {
      const el = d.querySelector('#session');
      return {
        text: el?.textContent?.trim() ?? '',
        id: el?.dataset.sessionId ?? '',
        name: el?.dataset.sessionName ?? '',
      };
    })()`);
  }

  /** 打开会话选择器。 */
  async function openSessionPicker() {
    const location = await locate("#session");
    await mouse(location.x, location.y, paneSession());
    await until("会话选择器打开", quickPickOpen);
  }

  /** 等待输入框出现并改写内容，用于会话改名。 */
  async function typeInInputBox(text: string) {
    const input = await until("输入框打开", () =>
      main<{ x: number; y: number } | undefined>(`(() => {
        const widget = document.querySelector('${quickInput}');
        if (!widget?.checkVisibility()) return;
        const box = widget.querySelector('.quick-input-box input')?.getBoundingClientRect();
        if (!box) return;
        return { x: box.x + 20, y: box.y + box.height / 2 };
      })()`),
    );
    await mouse(input.x, input.y);
    await key("a", "KeyA", 65, modifier);
    if (text) await cdp.command("Input.insertText", { text }, page);
    else await key("Backspace", "Backspace", 8);
  }

  /** 提交当前输入框。 */
  async function submitInputBox() {
    await key("Enter", "Enter", 13);
  }

  /** 取消当前输入框。 */
  async function cancelInputBox() {
    await key("Escape", "Escape", 27);
  }

  /** 等待侧栏显示指定模型且控件可操作。 */
  async function waitForModel(model = "e2e/fixture") {
    await until(`Pi 模型 ${model} 已就绪`, () =>
      view(
        `d.querySelector('#model')?.textContent === ${JSON.stringify(model)} && !d.querySelector('#model').disabled`,
      ),
    );
  }

  /** 选择框是否已经打开，用来确认侧栏按钮把选择器弹了出来。 */
  function quickPickOpen() {
    return main<boolean>(`document.querySelector('${quickInput}')?.checkVisibility() ?? false`);
  }

  /** 在已经打开的选择框里输入筛选词。 */
  async function filterQuickPick(text: string) {
    const input = await until("选择框的输入行", () =>
      main<{ x: number; y: number } | undefined>(`(() => {
        const box = document.querySelector('${quickInput} .quick-input-box input')?.getBoundingClientRect();
        if (!box) return;
        return { x: box.x + 20, y: box.y + box.height / 2 };
      })()`),
    );
    await mouse(input.x, input.y);
    await cdp.command("Input.insertText", { text }, page);
  }

  /** 读取当前 Quick Pick 每一行的 label、description 和来源 detail。 */
  function quickPickItems() {
    return main<QuickPickItem[]>(`[...document.querySelectorAll('${quickInput} .monaco-list-row')]
      .filter(row => row.checkVisibility())
      .map(row => ({
        label: row.querySelector('.quick-input-list-row:first-child .label-name')?.textContent?.trim() ?? '',
        description: row.querySelector('.quick-input-list-row:first-child .label-description')?.textContent?.trim() ?? '',
        detail: row.querySelector('.quick-input-list-label-meta .label-name')?.textContent?.trim() ?? '',
      }))`);
  }

  /** 在当前 Quick Pick 中选中指定 label 的行，不重新打开选择框。 */
  async function selectQuickPick(label: string) {
    await chooseQuickPick(label);
  }

  /** 按选择器和文本找到可见且可点的元素中心，重试到出现为止。 */
  async function locate(selector: string, label?: string) {
    const query = JSON.stringify(selector);
    const match = label === undefined ? "true" : `el.innerText.trim() === ${JSON.stringify(label)}`;
    return until(`可点击 ${label ?? selector}`, () =>
      view<{ x: number; y: number } | undefined>(`(() => {
      const el = [...d.querySelectorAll(${query})].find(el =>
        ${match} && el.checkVisibility() && !el.disabled);
      if (!el) return;
      const field = el.getBoundingClientRect();
      const frame = document.querySelector('#active-frame')?.getBoundingClientRect();
      return { x: field.x + field.width / 2 + (frame?.x ?? 0), y: field.y + field.height / 2 + (frame?.y ?? 0) };
    })()`),
    );
  }

  // 展开后才写出来源，展开一条就换成收起按钮，所以每次只能点一个。
  async function expandNotifications() {
    const collapsed = () =>
      main<number>(`document.querySelectorAll('${notificationItem}:not(.expanded)').length`);
    for (let left = await collapsed(); left > 0; left = await collapsed()) {
      const button = await main<{ x: number; y: number }>(`(() => {
        const item = document.querySelector('${notificationItem}:not(.expanded)');
        const btn = item.querySelector('.notification-list-item-toolbar-container ${expandIcon}')?.parentElement;
        const box = btn.getBoundingClientRect();
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      })()`);
      await mouse(button.x, button.y);
      await until("通知展开", async () => (await collapsed()) < left);
    }
  }

  /** 打开通知中心，读取每条通知的级别、来源和文本后收起。 */
  async function readNotifications() {
    const visible = () =>
      main<boolean>(`document.querySelector('${notificationCenter}')?.checkVisibility() ?? false`);
    if (!(await visible())) {
      await quickPick("Notifications: Show Notifications");
      await until("通知中心打开", visible);
    }
    await expandNotifications();
    const listed = await main<
      WorkbenchNotification[]
    >(`[...document.querySelectorAll('${notificationItem}')]
      .filter(item => item.checkVisibility())
      .map(item => {
        const icon = item.querySelector('.notification-list-item-icon')?.className ?? '';
        const source = item.querySelector('.notification-list-item-source')?.textContent?.trim() ?? '';
        return {
          severity: icon.includes('codicon-error') ? 'error'
            : icon.includes('codicon-warning') ? 'warning'
            : 'info',
          source: source.replace(/^[^:]*:\\s*/, ''),
          message: item.querySelector('.notification-list-item-message')?.textContent?.trim() ?? '',
        };
      })`);
    await quickPick("Notifications: Hide Notifications");
    await until("通知中心收起", async () => !(await visible()));
    return listed;
  }

  /**
   * 开始记录工作台通知，返回停止记录的函数。
   * 通知中心保留未清除的通知，所以只需比较开始和结束两次列出的差值，中间不用轮询。
   * 已知限制：VSCode 把级别、来源、文本都相同的通知归并成一条，重复的同一句看不出来。
   */
  async function recordNotifications() {
    const before = countNotifications(await readNotifications());
    return {
      /** 结束记录，返回这段时间新增的每一条通知。 */
      async stop() {
        const after = countNotifications(await readNotifications());
        return [...after].flatMap(([key, { notification, count }]) =>
          Array.from({ length: count - (before.get(key)?.count ?? 0) }, () => notification),
        );
      },
    };
  }

  // 侧栏的 prompt_result 只在页面里闪一下，收进数组才能当成取证终点读出来。
  // 表达式跑在 Webview 外层页面，监听和存储都要挂在里面那层窗口上。
  // 要在页面加载完后再装，提前装会被导航冲掉。
  async function watchPromptResults() {
    await view(`(() => {
      const frame = d.defaultView;
      frame.piPromptResults ??= [];
      if (frame.piPromptWatched) return true;
      frame.piPromptWatched = true;
      frame.addEventListener('message', event => {
        if (event.data?.type === 'prompt_result')
          frame.piPromptResults.push({ accepted: event.data.accepted });
      });
      return true;
    })()`);
  }

  /** 读侧栏收到的最后一条提问结果，还没有时返回 undefined。 */
  function lastPromptResult() {
    return view<PromptResult | undefined>(`d.defaultView.piPromptResults?.at(-1)`);
  }

  return {
    view,
    showSidebar,
    waitForModel,
    quickPickOpen,
    filterQuickPick,
    quickPickItems,
    selectQuickPick,
    openQuickPick,
    readNotifications,
    recordNotifications,
    watchPromptResults,
    lastPromptResult,
    session,
    openSessionPicker,
    typeInInputBox,
    submitInputBox,
    cancelInputBox,
    reloadWindow,
    async openSidebar() {
      await showSidebar();
      await waitForModel();
      await watchPromptResults();
    },
    /** 读取集成终端当前显示的提示和输出。 */
    readTerminalText: () =>
      main<string>(`[...document.querySelectorAll('${terminalRows}')]
        .filter(rows => rows.checkVisibility({ visibilityProperty: true }))
        .flatMap(rows => [...rows.children].map(row => row.textContent))
        .join('\\n')`),
    /** 聚焦当前集成终端并提交一行输入。 */
    async sendTerminalLine(text: string) {
      const focused = () =>
        main<boolean>(`document.activeElement?.classList.contains('xterm-helper-textarea')`);
      if (!(await focused())) {
        await quickPick("Terminal: Focus Terminal", "Focus Terminal");
        await until("集成终端输入框获得焦点", focused);
      }
      if (text) await cdp.command("Input.insertText", { text }, page);
      await key("Enter", "Enter", 13);
    },
    async hideSidebar() {
      await quickPick("View: Toggle Secondary Side Bar Visibility");
      await until("辅助侧栏已经收起", () =>
        main(`!document.querySelector('${secondary}')?.checkVisibility()`),
      );
    },
    async selectFixture() {
      const row = await until("资源管理器中的 fixture.txt", () =>
        main<{ x: number; y: number } | undefined>(`(() => {
        const el = [...document.querySelectorAll('.part.sidebar .monaco-list-row')].find(row => row.innerText.trim() === 'fixture.txt');
        if (!el?.checkVisibility()) return;
        const box = el.getBoundingClientRect();
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      })()`),
      );
      await mouse(row.x, row.y);
      const line = await until("测试文件已在编辑器打开", () =>
        main<{ x: number; y: number } | undefined>(`(() => {
        const el = document.querySelector('.monaco-editor .view-line');
        if (!el?.textContent.replace(/\\u00a0/g, ' ').includes('hello from workspace')) return;
        const box = el.getBoundingClientRect();
        return { x: box.x + 20, y: box.y + box.height / 2 };
      })()`),
      );
      await mouse(line.x, line.y);
      await key("a", "KeyA", 65, modifier);
      await until("编辑器显示已选中的文本", () =>
        main(`document.querySelector('.part.statusbar')?.innerText.includes('selected')`),
      );
    },
    async click(selector: string, label?: string) {
      const location = await locate(selector, label);
      await mouse(location.x, location.y, paneSession());
    },
    /** 在同一位置连点两次，第二次用来模拟提示消失前的重复提交。 */
    async clickTwice(selector: string, label?: string) {
      const location = await locate(selector, label);
      await mouse(location.x, location.y, paneSession());
      await mouse(location.x, location.y, paneSession());
    },
    async type(text: string) {
      await cdp.command("Input.insertText", { text }, paneSession());
    },
    endOfDraft: () => key("End", "End", 35, 2, paneSession()),
    enter: () => key("Enter", "Enter", 13, 0, paneSession()),
  };
}
