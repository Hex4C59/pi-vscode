// 页面：渲染 Pi 的聊天、工具输出和请求，保留输入框草稿。
import DOMPurify from "dompurify";
import { marked } from "marked";
import type {
  ChatEntry,
  ChatStatus,
  Dialog,
  HostToWebview,
  StartupDiagnostic,
  WebviewToHost,
} from "./protocol";

declare function acquireVsCodeApi(): {
  postMessage(message: WebviewToHost): void;
  getState(): { draft: string } | undefined;
  setState(state: { draft: string }): void;
};

const vscode = acquireVsCodeApi();
const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const conversation = element("conversation");
const empty = element("empty");
const entries = element("entries");
const interaction = element("interaction");
const dialogTitle = element("dialog-title");
const dialogFields = element("dialog-fields");
const diagnostic = element("diagnostic");
const diagnosticKind = element("diagnostic-kind");
const diagnosticMethods = element("diagnostic-methods");
const diagnosticStderr = element("diagnostic-stderr");
const composer = element<HTMLFormElement>("composer");
const prompt = element<HTMLTextAreaElement>("prompt");
const send = element<HTMLButtonElement>("send");
const stop = element<HTMLButtonElement>("stop");
const connect = element<HTMLButtonElement>("connect");
const openTerminal = element<HTMLButtonElement>("open-terminal");
const model = element<HTMLButtonElement>("model");
const command = element<HTMLButtonElement>("command");
const session = element<HTMLButtonElement>("session");
const sessionName = element("session-name");
const sessionId = element("session-id");
const renameSession = element<HTMLButtonElement>("rename-session");
const newSession = element<HTMLButtonElement>("new-session");
const attach = element<HTMLButtonElement>("attach");
const workspace = element("workspace");
const status = element("status");

let current: ChatStatus = { phase: "starting" };
let pendingText: string | undefined;
let dialogId: string | undefined;
let renderQueued = false;
const views = new Map<number, (entry: ChatEntry) => void>();
const updates = new Map<number, ChatEntry>();

const phaseText: Record<ChatStatus["phase"], string> = {
  offline: "Pi 未连接",
  starting: "正在连接 Pi…",
  idle: "",
  running: "Pi 正在处理…",
  stopping: "正在停止…",
  working: "请稍候…",
};

const failureText: Record<StartupDiagnostic["kind"], string> = {
  timeout: "连接超时：Pi 没有在握手时限内就绪。",
  process_exit: "进程退出：Pi 在握手完成前退出了。",
};

function updateControls() {
  const idle = current.phase === "idle" && !current.dialog;
  status.textContent =
    current.message || (idle && !current.model ? "请选择可用的模型。" : phaseText[current.phase]);
  status.hidden = !status.textContent;
  workspace.textContent = current.workspace ?? "未打开工作区";
  workspace.title = workspace.textContent;
  sessionName.textContent = current.session ? current.session.name || "未命名会话" : "未连接";
  sessionId.textContent = current.session?.id ?? "";
  sessionId.hidden = !current.session;
  session.title = current.session
    ? `${sessionName.textContent}\n${current.session.id}`
    : "尚未连接 Pi";
  session.dataset.sessionId = current.session?.id ?? "";
  session.dataset.sessionName = current.session?.name ?? "";
  session.disabled = !current.session || !idle;
  renameSession.disabled = !current.session || !idle;
  model.textContent = current.model ?? "选择模型";
  model.title = current.model ?? "选择模型";
  model.disabled = !idle;
  command.disabled = !idle;
  newSession.disabled = !idle;
  attach.disabled = !current.workspace;
  connect.hidden = current.phase !== "offline" || !current.workspace;
  openTerminal.hidden = !current.canOpenPiTerminal;
  stop.hidden = current.phase !== "running" && current.phase !== "stopping";
  stop.disabled = current.phase === "stopping";
  send.hidden = !stop.hidden || !connect.hidden;
  send.disabled = !idle || pendingText !== undefined || !prompt.value.trim();
  showDiagnostic(current.startupDiagnostic);
  showDialog(current.dialog);
}

function showDiagnostic(failure?: StartupDiagnostic) {
  diagnostic.hidden = !failure;
  if (!failure) return;
  // stderr 里可能有尖括号，一律走 textContent，不送进 Markdown。
  diagnosticKind.textContent = failureText[failure.kind];
  diagnosticKind.dataset.kind = failure.kind;
  diagnosticMethods.textContent = failure.uiMethods.length
    ? `握手期间收到扩展 UI 请求：${failure.uiMethods.join("、")}`
    : "";
  diagnosticMethods.hidden = !diagnosticMethods.textContent;
  diagnosticStderr.textContent = failure.stderr;
  diagnosticStderr.hidden = !failure.stderr;
}

function saveDraft() {
  vscode.setState({ draft: prompt.value });
  updateControls();
}

function scrollIfPinned(update: () => void) {
  const pinned =
    conversation.scrollHeight - conversation.clientHeight - conversation.scrollTop < 44;
  update();
  if (pinned) conversation.scrollTop = conversation.scrollHeight;
}

function showDialog(dialog?: Dialog) {
  if (dialogId === dialog?.id) return;
  dialogId = dialog?.id;
  interaction.hidden = !dialog;
  dialogFields.replaceChildren();
  if (!dialog) return;

  const { id } = dialog;
  function answer(value: string | boolean | null) {
    vscode.postMessage({ type: "dialog", id, value });
  }
  function action(label: string, value: string | boolean | null) {
    const button = document.createElement("button");
    button.textContent = label;
    button.onclick = () => answer(value);
    return button;
  }

  dialogTitle.textContent = dialog.title;
  if (dialog.method === "select") {
    for (const option of dialog.options) dialogFields.append(action(option, option));
  } else if (dialog.method === "confirm") {
    const message = document.createElement("p");
    message.textContent = dialog.message;
    dialogFields.append(message, action("确认", true), action("拒绝", false));
  } else {
    const form = document.createElement("form");
    const field = document.createElement(dialog.method === "editor" ? "textarea" : "input");
    field.setAttribute("aria-label", dialog.title);
    if (dialog.method === "editor") field.value = dialog.prefill ?? "";
    else field.placeholder = dialog.placeholder ?? "";
    const submit = document.createElement("button");
    submit.textContent = "提交";
    form.append(field, submit);
    form.onsubmit = (event) => {
      event.preventDefault();
      answer(field.value);
    };
    dialogFields.append(form);
  }
  dialogFields.append(action("取消", null));
}

function renderEntry(entry: ChatEntry) {
  let update = views.get(entry.id);
  if (!update) {
    if (entry.kind === "tool") {
      const card = document.createElement("details");
      const summary = document.createElement("summary");
      const name = document.createElement("span");
      const badge = document.createElement("span");
      const input = document.createElement("pre");
      const output = document.createElement("pre");
      name.textContent = entry.name;
      badge.className = "badge";
      summary.append(name, badge);
      input.textContent = entry.input;
      input.hidden = !entry.input;
      card.append(summary, input, output);
      card.className = "tool";
      entries.append(card);
      const labels = { running: "运行中", done: "完成", error: "失败", stopped: "已停止" };
      update = (next) => {
        if (next.kind !== "tool") return;
        badge.textContent = labels[next.status];
        badge.dataset.status = next.status;
        output.textContent = next.output;
        output.hidden = !next.output;
      };
    } else {
      const article = document.createElement("article");
      const content = document.createElement("div");
      article.className = `entry ${entry.kind}`;
      if (entry.kind === "assistant" || entry.kind === "user") {
        const speaker = document.createElement("div");
        speaker.className = "speaker";
        speaker.textContent = entry.kind === "assistant" ? "Pi" : "你";
        article.append(speaker);
      }
      article.append(content);
      entries.append(article);
      update = (next) => {
        if (next.kind === "tool") return;
        if (next.kind === "assistant") {
          // 模型回复可能带 HTML，渲染前去掉可执行内容、远程图片和命令链接。
          const html = marked.parse(next.text, { async: false });
          content.replaceChildren(
            DOMPurify.sanitize(html, {
              RETURN_DOM_FRAGMENT: true,
              ALLOWED_TAGS: [
                "a",
                "blockquote",
                "br",
                "code",
                "del",
                "em",
                "h1",
                "h2",
                "h3",
                "h4",
                "h5",
                "h6",
                "hr",
                "li",
                "ol",
                "p",
                "pre",
                "strong",
                "table",
                "tbody",
                "td",
                "th",
                "thead",
                "tr",
                "ul",
              ],
              ALLOWED_ATTR: ["href", "title", "start"],
              ALLOWED_URI_REGEXP: /^https?:\/\//i,
            }),
          );
        } else content.textContent = next.text;
      };
    }
    views.set(entry.id, update);
  }
  update(entry);
}

function queueEntry(entry: ChatEntry) {
  updates.set(entry.id, entry);
  if (renderQueued) return;
  renderQueued = true;
  // 侧栏暂时不绘制时也要处理增量，避免等不到下一帧。
  setTimeout(() => {
    renderQueued = false;
    scrollIfPinned(() => {
      for (const next of updates.values()) renderEntry(next);
      updates.clear();
      empty.hidden = views.size > 0;
    });
  }, 24);
}

prompt.value = vscode.getState()?.draft ?? "";
prompt.oninput = saveDraft;
prompt.onkeydown = (event) => {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  if (!send.disabled) composer.requestSubmit();
};
composer.onsubmit = (event) => {
  event.preventDefault();
  if (send.disabled) return;
  pendingText = prompt.value;
  updateControls();
  conversation.scrollTop = conversation.scrollHeight;
  vscode.postMessage({ type: "prompt", text: pendingText });
};
attach.onclick = () => vscode.postMessage({ type: "attach_selection" });
command.onclick = () => vscode.postMessage({ type: "pick_command" });
model.onclick = () => vscode.postMessage({ type: "pick_model" });
session.onclick = () => vscode.postMessage({ type: "pick_session" });
renameSession.onclick = () => vscode.postMessage({ type: "rename_session" });
newSession.onclick = () => vscode.postMessage({ type: "new_session" });
stop.onclick = () => vscode.postMessage({ type: "stop" });
connect.onclick = () => vscode.postMessage({ type: "connect" });
openTerminal.onclick = () => vscode.postMessage({ type: "open_pi_terminal" });

window.addEventListener("message", (event: MessageEvent<HostToWebview>) => {
  const message = event.data;
  switch (message.type) {
    case "snapshot":
      updates.clear();
      views.clear();
      entries.replaceChildren();
      for (const entry of message.entries) renderEntry(entry);
      empty.hidden = views.size > 0;
      conversation.scrollTop = conversation.scrollHeight;
      current = message.status;
      updateControls();
      break;
    case "status":
      current = message.status;
      updateControls();
      break;
    case "entry":
      queueEntry(message.entry);
      break;
    case "draft":
      prompt.value =
        message.append && prompt.value.trim() ? `${prompt.value}\n\n${message.text}` : message.text;
      saveDraft();
      prompt.focus();
      prompt.setSelectionRange(prompt.value.length, prompt.value.length);
      break;
    case "prompt_result":
      if (message.accepted && prompt.value === pendingText) prompt.value = "";
      pendingText = undefined;
      saveDraft();
      break;
  }
});

updateControls();
vscode.postMessage({ type: "ready" });
