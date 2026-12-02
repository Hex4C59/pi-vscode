// 工作台操作：集中定位 VS Code 界面，用键盘和鼠标完成用户动作。
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { until, type Cdp } from "./cdp";

const secondary = ".part.auxiliarybar";
const quickInput = ".quick-input-widget";
const terminalRows = ".xterm-screen .xterm-rows";
const notificationToast = ".notification-toast";
const modifier = process.platform === "darwin" ? 4 : 2;
// Webview 的 target URL 用扩展 ID 定位；跟 package.json 的 publisher 保持同一来源。
const manifest = JSON.parse(readFileSync(resolve("package.json"), "utf8")) as {
  publisher: string;
  name: string;
};
const extensionId = `${manifest.publisher}.${manifest.name}`;

/** Quick Pick 一行里的三个展示字段，来源 detail 在第二行。 */
export type QuickPickItem = {
  label: string;
  description: string;
  detail: string;
};

/** 工作台弹出的一条通知的级别和文本。 */
export type WorkbenchNotification = {
  severity: "info" | "warning" | "error";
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
type ClipboardPaste = { trusted: boolean; text: string; image?: string };

export function workbench(cdp: Cdp, page: string) {
  let pane: { sessionId: string } | undefined;
  const main = <T>(expression: string) => cdp.read<T>(page, expression);
  const paneSession = () => {
    if (!pane) throw new Error("侧栏尚未附着");
    return pane.sessionId;
  };
  // Webview 在新版 VS Code 里是独立 target；旧嵌入式结构仍回退到 #active-frame。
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
    text?: string,
  ) {
    const args = { key, code, windowsVirtualKeyCode, modifiers };
    // Chromium 用带文本的按下事件触发原生按钮和输入框的 Enter 默认动作。
    await cdp.command(
      "Input.dispatchKeyEvent",
      { ...args, type: text ? "keyDown" : "rawKeyDown", text },
      session,
    );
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

  // 机器慢时命令面板可能还没列出命令，点击也可能落在列表重排前的行上。
  // 没出现预期结果就重开面板再来一次，只对要等可见结果的命令用。
  async function runCommand(
    text: string,
    query: string,
    result: { label: string; read: () => Promise<boolean> },
  ) {
    for (let attempt = 1; ; attempt++) {
      try {
        await quickPick(text, query);
        await until(result.label, result.read);
        return;
      } catch (error) {
        if (attempt === 2) throw error;
        await key("Escape", "Escape", 27);
      }
    }
  }

  async function openQuickPick(query: string) {
    await until("工作台就绪", () => main(`!!document.querySelector('.monaco-workbench')`));
    const editor = await main<{ x: number; y: number }>(`(() => {
      const line = [...document.querySelectorAll('.part.editor .view-line')]
        .find(el => el.checkVisibility());
      if (line) {
        const box = line.getBoundingClientRect();
        return { x: box.x + 1, y: box.y + box.height / 2 };
      }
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

  /** 页面被销毁重建后，旧 CDP 会话读不到新文档，需要重新附着。 */
  async function reattachPane() {
    if (pane)
      await cdp
        .command("Target.detachFromTarget", { sessionId: pane.sessionId })
        .catch(() => undefined);
    pane = await cdp.attach(
      "Pi Webview",
      (target) =>
        target.url.includes("vscode-webview") && target.url.includes(`extensionId=${extensionId}`),
    );
  }

  /** 打开并连接侧栏页面，供模型尚未就绪时检查启动状态。 */
  async function showSidebar() {
    const visible = () =>
      main<boolean>(`(() => {
        const bar = document.querySelector('${secondary}');
        return Boolean(bar?.checkVisibility() && bar.innerText.split('\\n').some(line => line.trim().toLowerCase() === 'pi'));
      })()`);
    // 窗口重载后侧栏可能已经恢复，命令面板此时不一定会打开。
    if (!(await visible()))
      await runCommand("Pi: Open Sidebar", "Pi: Open Sidebar", {
        label: "Pi 位于辅助侧栏",
        read: visible,
      });
    await until("Pi 位于辅助侧栏", visible);
    await reattachPane();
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
    await until("会话列表已填入", async () => (await quickPickItems()).length > 0);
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

  /** 等待侧栏连接完成：会话控件可用且还没有待答提示。 */
  async function waitForModel() {
    await until(
      "Pi 会话已就绪",
      () =>
        view(
          `!!d.querySelector('#new-session') && !d.querySelector('#new-session').disabled && !!d.querySelector('#session')?.dataset.sessionId`,
        ),
      20_000,
    );
  }

  /** 在侧栏里点一个目前可见的控件。 */
  async function locateClick(selector: string) {
    const location = await locate(selector);
    await mouse(location.x, location.y, paneSession());
  }

  /** 打开插件设置并等清单加载完成。 */
  async function openSettings() {
    await locateClick("#session-more");
    await locateClick("#settings-open");
    await until("设置页显示 Pi 插件", () =>
      view(`!!d.querySelector('#plugin-source') &&
        !d.querySelector('#plugins-loading')?.checkVisibility()`),
    );
  }

  /** 从输入区打开模型候选。 */
  async function openModelPicker() {
    await locateClick("#model-effort-trigger");
    await until("模型弹窗打开", () =>
      view(`d.querySelector('#model-popover')?.matches(':popover-open')`),
    );
    await until("Provider 可以选择", () =>
      view(`!!d.querySelector('#model-provider button:enabled')`),
    );
  }

  async function selectProvider(provider: string) {
    if (await view(`d.querySelector('#model-list')?.checkVisibility()`))
      await locateClick("#picker-back");
    await locateClick(`#model-provider button[data-provider=${JSON.stringify(provider)}]`);
    await until("Provider 模型已显示", () =>
      view(
        `d.querySelector('#model-list')?.checkVisibility() && d.querySelector('#model-list button')?.dataset.provider === ${JSON.stringify(provider)}`,
      ),
    );
  }

  /** 从输入区模型候选选择模型并等 Pi 确认值更新。 */
  async function selectModel(model = "e2e/fixture") {
    const [provider, ...rest] = model.split("/");
    const id = rest.join("/");
    const open = await view<boolean>(`d.querySelector('#model-popover')?.matches(':popover-open')`);
    if (!open) await openModelPicker();
    await selectProvider(provider);
    const choice = `#model-list button[data-provider=${JSON.stringify(provider)}][data-model-id=${JSON.stringify(id)}]`;
    await locateClick(choice);
    await until(`输入区显示 ${model}`, () =>
      view(
        `d.querySelector('#model-effort-trigger')?.title.startsWith(${JSON.stringify(`${provider}/${id} ·`)})`,
      ),
    );
  }

  /** 返回对话页。 */
  async function backToChat() {
    if (await view<boolean>(`d.querySelector('#settings')?.checkVisibility() ?? false`)) {
      await locateClick("#settings-back");
      await until("回到对话页", () => view(`!d.querySelector('#settings')?.checkVisibility()`));
      return;
    }
    if (await view<boolean>(`d.querySelector('#model-popover')?.matches(':popover-open')`))
      await key("Escape", "Escape", 27, 0, paneSession());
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
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const field = el.getBoundingClientRect();
      const frame = document.querySelector('#active-frame')?.getBoundingClientRect();
      return { x: field.x + field.width / 2 + (frame?.x ?? 0), y: field.y + field.height / 2 + (frame?.y ?? 0) };
    })()`),
    );
  }

  /**
   * 开始记录工作台通知，返回停止记录的函数。
   * 通知弹出后过一会儿就消失，通知中心空了也会自动收起，
   * 所以边弹出边记，不靠事后比较通知中心。
   */
  async function recordNotifications() {
    await main(`(() => {
      const page = document.defaultView;
      page.piNotifications = [];
      page.piNotificationSeen = new WeakSet();
      const record = (toast) => {
        if (page.piNotificationSeen.has(toast)) return;
        page.piNotificationSeen.add(toast);
        const icon = toast.querySelector('.notification-list-item-icon')?.className ?? '';
        page.piNotifications.push({
          severity: icon.includes('codicon-error') ? 'error'
            : icon.includes('codicon-warning') ? 'warning'
            : 'info',
          message: toast.querySelector('.notification-list-item-message')?.textContent?.trim() ?? '',
        });
      };
      const observer = new MutationObserver((mutations) => {
        for (const mutation of mutations)
          for (const node of mutation.addedNodes) {
            if (!(node instanceof HTMLElement)) continue;
            if (node.matches('${notificationToast}')) record(node);
            for (const toast of node.querySelectorAll('${notificationToast}')) record(toast);
          }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      page.piNotificationObserver = observer;
      return true;
    })()`);
    const read = () => main<WorkbenchNotification[]>(`window.piNotifications ?? []`);
    return {
      read,
      /** 停止记录，返回这段时间弹出的每一条通知。 */
      stop: () =>
        main<WorkbenchNotification[]>(`(() => {
          const page = document.defaultView;
          page.piNotificationObserver?.disconnect();
          page.piNotificationObserver = undefined;
          return page.piNotifications ?? [];
        })()`),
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

  /** 用工作台的剪贴板写入测试夹具，再按粘贴键并记录浏览器实际交付的数据。 */
  async function pasteClipboard(value: string | Buffer) {
    const origin = await main<string>("location.origin");
    await cdp.command("Browser.grantPermissions", {
      origin,
      permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"],
    });
    const write =
      typeof value === "string"
        ? `navigator.clipboard.writeText(${JSON.stringify(value)})`
        : `navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([
        Uint8Array.from(atob(${JSON.stringify(value.toString("base64"))}), c => c.charCodeAt(0))
      ], { type: 'image/png' }) })])`;
    const { exceptionDetails } = await cdp.command<{
      exceptionDetails?: { exception?: { description: string }; text: string };
    }>("Runtime.evaluate", { expression: write, awaitPromise: true, userGesture: true }, page);
    if (exceptionDetails)
      throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return pasteCurrentClipboard();
  }

  /** 用真实粘贴键核对刚复制的内容。 */
  async function pasteCurrentClipboard() {
    if (!(await view("d.activeElement?.id === 'prompt'"))) await locateClick("#prompt");
    await view(`(() => {
      const frame = d.defaultView;
      frame.piClipboardPaste = undefined;
      d.querySelector('#prompt').addEventListener('paste', event => {
        const { clipboardData, isTrusted: trusted } = event;
        const text = clipboardData.getData('text/plain');
        const file = clipboardData.files[0];
        if (!file) {
          frame.piClipboardPaste = { trusted, text };
          return;
        }
        const reader = new frame.FileReader();
        reader.onload = () => { frame.piClipboardPaste = { trusted, text, image: reader.result }; };
        reader.readAsDataURL(file);
      }, { once: true });
      return true;
    })()`);
    await key("v", "KeyV", 86, modifier, paneSession());
    return until("输入框收到真实粘贴事件", () =>
      view<ClipboardPaste>("d.defaultView.piClipboardPaste"),
    );
  }

  const editorSelection = () =>
    main<{ name: string; position: string }>(`({
      name: document.querySelector('.part.editor .tab.active .label-name')?.textContent.trim() ?? '',
      position: document.querySelector('.part.statusbar')?.innerText ?? ''
    })`);

  async function focusEditorLine(name: string, line: number) {
    const location = await until("编辑器显示目标行", () =>
      main<{ x: number; y: number } | undefined>(`(() => {
        if (document.querySelector('.part.editor .tab.active .label-name')?.textContent.trim() !== ${JSON.stringify(name)}) return;
        const el = document.querySelectorAll('.part.editor .view-lines .view-line')[${line - 1}];
        if (!el?.checkVisibility()) return;
        const box = el.getBoundingClientRect();
        return { x: box.x + 1, y: box.y + box.height / 2 };
      })()`),
    );
    await mouse(location.x, location.y);
    await until("光标在目标行首", async () =>
      (await editorSelection()).position.includes(`Ln ${line}, Col 1`),
    );
  }

  function editorTitlePiAction() {
    return until("编辑器标题栏显示 Pi 图标", () =>
      main<
        | {
            text: string;
            width: number;
            height: number;
            backgroundImage: string;
            maskImage: string;
          }
        | undefined
      >(`(() => {
        const action = [...document.querySelectorAll('.part.editor .action-label')]
          .find(el => [el.getAttribute('aria-label'), el.getAttribute('title')]
            .some(label => label?.includes('Pi: Open Sidebar')));
        if (!action?.checkVisibility()) return;
        const box = action.getBoundingClientRect();
        const style = getComputedStyle(action);
        return {
          text: action.textContent?.trim() ?? '',
          width: box.width,
          height: box.height,
          backgroundImage: style.backgroundImage,
          maskImage: style.maskImage,
        };
      })()`),
    );
  }

  async function clickEditorTitlePiAction() {
    const location = await until("可点击编辑器标题栏的 Pi 图标", () =>
      main<{ x: number; y: number } | undefined>(`(() => {
        const action = [...document.querySelectorAll('.part.editor .action-label')]
          .find(el => [el.getAttribute('aria-label'), el.getAttribute('title')]
            .some(label => label?.includes('Pi: Open Sidebar')));
        if (!action?.checkVisibility()) return;
        const box = action.getBoundingClientRect();
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      })()`),
    );
    await mouse(location.x, location.y);
    await until("Pi 辅助侧栏重新打开", () =>
      main<boolean>(`document.querySelector('${secondary}')?.checkVisibility() ?? false`),
    );
  }

  return {
    /** 展开附加工具菜单，再点击具体菜单项。 */
    async chooseContextTool(
      selector: "#attach" | "#attach-image" | "#attach-diagnostic" | "#command",
    ) {
      await locateClick("#context-toggle");
      await locateClick(selector);
    },
    /** 拖动辅助侧栏与编辑区之间的分隔线，以 Webview 的实际视口宽度为准。 */
    async resizeSidebar(width: number) {
      // 桌面缩放和首次布局可能使一次拖动落在相邻像素，按实际视口再校准。
      for (let attempt = 0; attempt < 3; attempt++) {
        const current = await view<number>("d.defaultView.innerWidth");
        if (current === width) return;
        const { x, y, onRight } = await main<{ x: number; y: number; onRight: boolean }>(`(() => {
        const bar = document.querySelector('${secondary}').getBoundingClientRect();
        const onRight = bar.left > document.querySelector('.part.editor').getBoundingClientRect().left;
        const edge = onRight ? bar.left : bar.right;
        const sash = [...document.querySelectorAll('.monaco-sash.vertical:not(.disabled)')]
          .map(el => el.getBoundingClientRect())
          .find(box => box.height > 100 && box.left <= edge && box.right >= edge);
        if (!sash) throw new Error('辅助侧栏分隔线不可见');
        return { x: sash.x + sash.width / 2, y: sash.y + sash.height / 2, onRight };
      })()`);
        const end = x + (onRight ? current - width : width - current);
        const drag = (type: string, x: number, buttons: number) =>
          cdp.command(
            "Input.dispatchMouseEvent",
            { type, x, y, button: "left", buttons, clickCount: 1 },
            page,
          );
        await drag("mousePressed", x, 1);
        await drag("mouseMoved", end, 1);
        await drag("mouseReleased", end, 0);
        await cdp.command(
          "Runtime.evaluate",
          {
            expression:
              "new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))",
            awaitPromise: true,
          },
          page,
        );
      }
      const actual = await view<number>("d.defaultView.innerWidth");
      if (actual !== width) throw new Error(`侧栏目标 ${width}px，实际 ${actual}px`);
    },
    /** 读取工作台真实侧栏底色，供 Webview 主题验收独立比对。 */
    sidebarColor: () =>
      main<string>(`getComputedStyle(document.querySelector('${secondary}')).backgroundColor`),
    /** 从工作台读取辅助侧栏边界，供桌面截图裁切。 */
    sidebarBounds: () =>
      main<{ x: number; y: number; width: number; height: number }>(
        `document.querySelector('${secondary}').getBoundingClientRect().toJSON()`,
      ),
    /** 用工作台内置的主题选择器切换真实颜色主题。 */
    async setColorTheme(
      theme: "Dark Modern" | "Light Modern" | "One Dark Pro" | "Dark High Contrast",
    ) {
      await quickPick("Preferences: Color Theme", "Color Theme");
      // 主题列表只渲染当前可见行，先过滤才能选择位于列表末尾的高对比主题。
      if (theme === "Dark High Contrast") {
        await until("颜色主题列表已打开", () =>
          main(
            `document.querySelector('${quickInput} input')?.placeholder.includes('Color Theme')`,
          ),
        );
        await typeInInputBox(theme);
      }
      await chooseQuickPick(theme);
      const kind =
        theme === "Dark High Contrast"
          ? "vscode-high-contrast"
          : theme === "Light Modern"
            ? "vscode-light"
            : "vscode-dark";
      await until(`Webview 已切换到 ${theme}`, () => view(`d.body.classList.contains('${kind}')`));
    },
    view,
    editorTitlePiAction,
    clickEditorTitlePiAction,
    activeEditorLabel: () =>
      main<string>(
        `document.querySelector('.part.editor .tab.active .label-name')?.textContent ?? ''`,
      ),
    focusEditorLine,
    /** 读取 Monaco 错误标记，等语言服务完成检查后再操作侧栏。 */
    hasEditorError: () => main<boolean>(`!!document.querySelector('.part.editor .squiggly-error')`),
    /** 读取可见 Diff 编辑器的两侧文本，核对预览来自当前审批。 */
    readDiff: () =>
      main<{ before: string; after: string } | undefined>(`(() => {
        const editor = [...document.querySelectorAll('.monaco-diff-editor')].find(el => el.checkVisibility());
        if (!editor) return;
        const lines = side => [...editor.querySelectorAll(side + ' .view-lines .view-line')]
          .map(line => line.textContent.replace(/\\u00a0/g, ' ')).join('\\n').trimEnd();
        return { before: lines('.editor.original'), after: lines('.editor.modified') };
      })()`),
    showSidebar,
    waitForModel,
    openSettings,
    openModelPicker,
    selectProvider,
    selectModel,
    backToChat,
    quickPickOpen,
    filterQuickPick,
    quickPickItems,
    selectQuickPick,
    openQuickPick,
    recordNotifications,
    watchPromptResults,
    lastPromptResult,
    pasteClipboard,
    pasteCurrentClipboard,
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
    /** 只附着侧栏、不等待连接；用于页面重开后再单独等快照的场景。 */
    async attachSidebar() {
      await showSidebar();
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
      // 收起会销毁 Webview 文档，旧 CDP 会话随之失效，下次读取前要重新附着。
      await quickPick("View: Toggle Secondary Side Bar Visibility");
      await until("辅助侧栏已经收起", () =>
        main(`!document.querySelector('${secondary}')?.checkVisibility()`),
      );
      if (pane) {
        await cdp
          .command("Target.detachFromTarget", { sessionId: pane.sessionId })
          .catch(() => undefined);
        pane = undefined;
      }
    },
    /** 从资源管理器打开测试文件并定位到指定行首。 */
    async openEditorFile(name: string, line = 1) {
      const row = await until(`资源管理器中的 ${name}`, () =>
        main<{ x: number; y: number } | undefined>(`(() => {
          const el = [...document.querySelectorAll('.part.sidebar .monaco-list-row')]
            .find(item => item.innerText.trim() === ${JSON.stringify(name)});
          if (!el?.checkVisibility()) return;
          const box = el.getBoundingClientRect();
          return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        })()`),
      );
      await mouse(row.x, row.y);
      await focusEditorLine(name, line);
    },
    /** 读取工作台报告的文件名、光标和选中字符数。 */
    editorSelection,
    /** 从当前光标用 Shift 和方向键选中若干行。 */
    async selectEditorLines(count: number, direction: "up" | "down") {
      for (let i = 0; i < count; i++) {
        if (direction === "up") await key("ArrowUp", "ArrowUp", 38, 8);
        else await key("ArrowDown", "ArrowDown", 40, 8);
      }
      await until("编辑器显示选区", () =>
        main(`document.querySelector('.part.statusbar')?.innerText.includes('selected')`),
      );
    },
    /** 把真实输入送给当前文件编辑器，不执行保存。 */
    typeInEditor: (text: string) => cdp.command("Input.insertText", { text }, page),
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
    /** 先设置替换范围，再用真实输入事件编辑草稿。 */
    async replaceDraft(text: string) {
      const location = await locate("#prompt");
      await mouse(location.x, location.y, paneSession());
      // 工作台会异步处理 Webview 转发的 Ctrl+A，可能在文字插入后重新全选。
      await view(`(() => {
        const input = d.querySelector('#prompt');
        input.setSelectionRange(0, input.value.length);
        return true;
      })()`);
      if (text) await cdp.command("Input.insertText", { text }, paneSession());
      else await key("Backspace", "Backspace", 8, 0, paneSession());
      await until("草稿显示替换后的文本", async () => {
        return (await view<string>(`d.querySelector('#prompt')?.value ?? ''`)) === text;
      });
    },
    async type(text: string) {
      await cdp.command("Input.insertText", { text }, paneSession());
    },
    /** 选择 Webview 原生下拉框的选项并等待 change 事件处理完。 */
    async selectOption(selector: string, value: string) {
      await until("下拉框出现且可操作", () =>
        view<boolean>(
          `(() => { const el = d.querySelector(${JSON.stringify(selector)}); return !!el && el.checkVisibility() && !el.disabled; })()`,
        ),
      );
      await view(
        `(() => { const el = d.querySelector(${JSON.stringify(selector)}); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`,
      );
    },
    endOfDraft: () => key("End", "End", 35, 2, paneSession()),
    enter: () => key("Enter", "Enter", 13, 0, paneSession(), "\r"),
    shiftEnter: () => key("Enter", "Enter", 13, 8, paneSession(), "\r"),
    arrowLeft: () => key("ArrowLeft", "ArrowLeft", 37, 0, paneSession()),
    arrowDown: () => key("ArrowDown", "ArrowDown", 40, 0, paneSession()),
    arrowUp: () => key("ArrowUp", "ArrowUp", 38, 0, paneSession()),
    escape: () => key("Escape", "Escape", 27, 0, paneSession()),
  };
}
