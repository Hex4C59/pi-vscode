// 独立设计样机。所有交互只更新此页面的示例数据。
/* global document */
const byId = (id) => document.getElementById(id);
const sample = "修复空标题导致的保存失败，并补一个回归测试。";
const session = {
  question: sample,
  title: "空标题保存失败",
  scene: "approve",
  queue: [],
  refs: [],
  packages: ["sample-review"],
  pending: false,
  page: "",
  queueMode: "追加",
};
let timer;
let menuOwner;
function button(label, act, style = "") {
  const element = document.createElement("button");
  element.type = "button";
  element.textContent = label;
  element.className = style;
  element.onclick = act;
  return element;
}
function text(parent, value, className = "", tag = "p") {
  const el = document.createElement(tag);
  el.textContent = value;
  el.className = className;
  parent.append(el);
  return el;
}
function closeMenu(focus = false) {
  byId("menu").hidden = true;
  if (focus) menuOwner?.focus();
}
function menu(owner, items) {
  const panel = byId("menu");
  menuOwner = owner;
  panel.replaceChildren(
    ...items.map(([label, action]) =>
      button(label, () => {
        closeMenu(true);
        action();
      }),
    ),
  );
  panel.hidden = false;
  const bottom = owner.closest("#composer");
  panel.style.top = bottom ? "auto" : "42px";
  panel.style.bottom = bottom ? `${bottom.offsetHeight + 16}px` : "auto";
  panel.querySelector("button")?.focus();
}
document.addEventListener("keydown", (e) => {
  const m = byId("menu");
  if (!m.hidden && e.key === "Escape") {
    e.preventDefault();
    closeMenu(true);
  } else if (!m.hidden && ["ArrowDown", "ArrowUp"].includes(e.key)) {
    e.preventDefault();
    const opts = [...m.children];
    opts[
      (opts.indexOf(document.activeElement) + (e.key === "ArrowDown" ? 1 : -1) + opts.length) %
        opts.length
    ].focus();
  }
});
document.addEventListener("pointerdown", (e) => {
  if (!byId("menu").contains(e.target) && e.target !== menuOwner) closeMenu();
});
function code(diff = false, fixed = false) {
  const root = byId("code");
  root.replaceChildren();
  byId("tab").textContent = diff ? "±   title.ts · 拟写变更" : "TS   title.ts";
  const source = [
    ["", "export function getTitle(value: string) {"],
    ...(diff
      ? [
          ["del", "−  return value.trim();"],
          ["add", '+  return value.trim() || "无标题";'],
        ]
      : [["", fixed ? '  return value.trim() || "无标题";' : "  return value.trim();"]]),
    ["", "}"],
  ];
  source.forEach(([style, line], i) => {
    const row = text(root, "", `line ${style}`, "span");
    text(row, String(i + 1), "", "i");
    row.append(document.createTextNode(line));
  });
  if (diff) {
    document.querySelector(".editor").classList.add("show-diff");
    root.append(
      button("返回审阅", () => {
        document.querySelector(".editor").classList.remove("show-diff");
        byId("review-target")?.focus();
      }),
    );
  } else document.querySelector(".editor").classList.remove("show-diff");
}
function move(scene) {
  clearTimeout(timer);
  endRename(false);
  closeMenu();
  session.page = "";
  session.scene = scene;
  byId("scene").value = scene === "denied" ? "stopped" : scene;
  render();
}
function newSession() {
  session.title = "新会话";
  session.question = "";
  session.refs = [];
  session.queue = [];
  byId("draft").value = "";
  move("empty");
  byId("draft").focus();
}
function submit() {
  const draft = byId("draft"),
    value = draft.value.trim();
  if (!value) return;
  if (session.scene === "run") {
    session.queue.push(`${session.queueMode} · ${value}`);
    draft.value = "";
    render();
    return;
  }
  if (["approve", "offline"].includes(session.scene)) return;
  session.question = value;
  session.title = value.length > 16 ? value.slice(0, 16) + "…" : value;
  session.refs = [];
  session.queue = [];
  draft.value = "";
  move("run");
  timer = setTimeout(() => move("approve"), 2300);
}
function stop() {
  byId("draft").value = [
    ...session.queue.map((v) => v.substring(v.indexOf(" · ") + 3)),
    byId("draft").value,
  ]
    .filter(Boolean)
    .join("\n");
  session.queue = [];
  move("stopped");
}
function drawActions() {
  const actions = byId("actions");
  actions.replaceChildren();
  const running = session.scene === "run";
  if (running || session.scene === "approve") actions.append(button("停止", stop));
  if (running) {
    actions.append(
      button(session.queueMode, submit),
      button("▾", (e) =>
        menu(
          e.currentTarget,
          ["追加", "插话"].map((mode) => [
            mode,
            () => {
              session.queueMode = mode;
              drawActions();
            },
          ]),
        ),
      ),
    );
  } else if (!["approve", "offline"].includes(session.scene)) {
    const send = button("发送 ↑", submit, "primary");
    send.disabled = !byId("draft").value.trim();
    actions.append(send);
  }
  byId("model").disabled = byId("permission").disabled =
    running || session.scene === "approve" || session.scene === "offline";
}
function settings() {
  session.page = "settings";
  const p = byId("page");
  p.replaceChildren(button("‹ 返回会话", () => move(session.scene)));
  if (session.scene === "approve") p.append(button("返回审阅", () => move("approve")));
  text(p, "插件与设置", "", "h2");
  text(p, "已配置的插件", "label");
  for (const pkg of session.packages) {
    const row = text(p, pkg + " · 项目 ");
    row.append(
      button("移除", () => {
        session.packages = session.packages.filter((v) => v !== pkg);
        session.pending = true;
        settings();
      }),
    );
  }
  const label = text(p, "添加项目插件", "", "label"),
    input = document.createElement("input");
  input.placeholder = "npm 包名或本地路径";
  label.append(input);
  p.append(
    button("安装", () => {
      const name = input.value.trim();
      if (!name || session.packages.includes(name)) return;
      session.packages.push(name);
      session.pending = true;
      settings();
    }),
  );
  if (session.pending) {
    text(p, "插件已配置，等待应用。", "notice");
    const apply = button("应用插件变更", () => {
      session.pending = false;
      settings();
      text(p, "已接续示例会话，命令列表已刷新。", "finished");
    });
    apply.disabled = ["run", "approve"].includes(session.scene);
    p.append(apply);
    if (apply.disabled) text(p, "会话空闲后可以应用。");
  }
  showPage();
}
function showPage() {
  for (const id of ["decision", "composer", "feed"]) byId(id).hidden = true;
  byId("page").hidden = false;
}
function runtime() {
  const p = byId("page");
  p.replaceChildren(button("‹ 返回会话", () => move(session.scene)));
  text(p, "运行详情", "", "h2");
  text(p, "工作区", "label");
  text(p, "pi-vscode");
  text(p, "插件上报", "label");
  text(p, "Permissions: auto · Sandbox: net");
  if (session.scene === "offline") text(p, "示例诊断：启动握手超时。", "", "pre");
  showPage();
}
function drawDecision() {
  const panel = byId("decision");
  panel.replaceChildren();
  panel.hidden = session.scene !== "approve";
  if (panel.hidden) return;
  panel.setAttribute("aria-labelledby", "approval-heading");
  text(panel, "允许修改文件？", "", "h3").id = "approval-heading";
  const diff = button("src/title.ts", () => code(true));
  diff.id = "review-target";
  diff.setAttribute("aria-label", "查看 src/title.ts 的 Diff");
  text(diff, "查看 Diff ↗", "diff-link", "span");
  panel.append(diff);
  text(panel, "空白标题将保存为「无标题」。");
  const actions = document.createElement("div");
  actions.className = "approval-actions";
  actions.append(
    button("允许这次", () => move("done"), "primary"),
    button("拒绝", () => move("denied")),
  );
  panel.append(actions);
}
function render() {
  const scene = session.scene,
    feed = byId("feed");
  byId("page").hidden = true;
  byId("composer").hidden = feed.hidden = false;
  byId("history").textContent = session.title + " ⌄";
  code(false, scene === "done");
  feed.replaceChildren();
  if (scene === "empty") {
    const el = text(feed, "", "empty", "section");
    text(el, "π", "", "b");
    text(el, "你想在这个项目里做什么？", "", "h2");
    el.append(
      button(
        "试写一个修复任务",
        () => {
          byId("draft").value = sample;
          byId("draft").focus();
          drawActions();
        },
        "link",
      ),
    );
  } else if (scene === "offline") {
    text(feed, "Pi 连接中断", "", "h2");
    text(feed, "未能接续当前会话。可以保留草稿后重试。");
    feed.append(
      button("重新连接", () => move("empty")),
      button("运行详情", runtime),
    );
  } else {
    const user = text(feed, "", "user", "section");
    text(user, "你", "label", "span");
    text(user, session.question || sample, "", "div");
    const mark = text(feed, "", "assistant-mark", "span");
    mark.setAttribute("role", "img");
    mark.setAttribute("aria-label", "Pi 回复");
    text(feed, "我会检查保存逻辑，并用空白标题重现这个问题。");
    const steps = document.createElement("details");
    feed.append(steps);
    text(steps, scene === "run" ? "正在读取 src/title.ts" : "已检查 2 个文件", "", "summary");
    text(steps, "read  src/title.ts\nread  tests/title.test.ts", "", "pre");
    if (scene === "approve") text(feed, "保存时只调用了 trim()，全空白的标题仍会写成空字符串。");
    if (scene === "done") {
      text(feed, "✓ 已完成", "finished");
      text(feed, "空白标题现在会保存为「无标题」。已有标题仍然保留原值。");
      text(feed, "✓ title.test.ts · 2 项通过", "finished");
    }
    if (scene === "denied") text(feed, "已拒绝此次写入，文件保留原内容。", "notice");
    if (scene === "stopped") text(feed, "已停止。", "notice");
    if (scene === "failed") {
      text(feed, "× 修改失败 · 文件已被编辑", "error");
      feed.append(
        button("准备重试", () => {
          byId("draft").value = "请重新读取 src/title.ts，再检查空标题。";
          byId("draft").focus();
          drawActions();
        }),
      );
    }
    for (const msg of session.queue) text(feed, msg, "notice");
  }
  drawDecision();
  byId("refs").replaceChildren(
    ...session.refs.map((ref) =>
      button(
        ref + " ×",
        () => {
          session.refs = session.refs.filter((v) => v !== ref);
          render();
        },
        "chip",
      ),
    ),
  );
  drawActions();
}
function beginRename() {
  const input = byId("rename-title");
  byId("rename").hidden = false;
  input.value = session.title;
  byId("rename-save").disabled = !input.value.trim();
  input.focus();
  input.select();
}
function endRename(restoreFocus = true) {
  if (byId("rename").hidden) return;
  byId("rename").hidden = true;
  if (restoreFocus) byId("history").focus();
}
function saveRename() {
  const title = byId("rename-title").value.trim();
  if (!title) return;
  session.title = title;
  byId("history").textContent = title + " ⌄";
  endRename();
}
byId("rename-save").onclick = saveRename;
byId("rename-cancel").onclick = () => endRename();
byId("rename-title").oninput = (e) => {
  byId("rename-save").disabled = !e.target.value.trim();
};
byId("rename").onkeydown = (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === "Escape") {
    e.preventDefault();
    endRename();
  }
  if (e.key === "Enter" && e.target === byId("rename-title")) {
    e.preventDefault();
    saveRename();
  }
};
byId("rename").addEventListener("focusout", (e) => {
  if (!e.currentTarget.contains(e.relatedTarget)) endRename(false);
});
byId("new").onclick = newSession;
byId("history").onclick = (e) =>
  menu(e.currentTarget, [
    [
      session.title,
      () => {
        closeMenu();
        byId("history").focus();
      },
    ],
    ["新建会话", newSession],
  ]);
byId("more").onclick = (e) =>
  menu(e.currentTarget, [
    ["重命名会话", beginRename],
    ["插件与设置", settings],
    ["运行详情", runtime],
  ]);
byId("attach").onclick = (e) =>
  menu(
    e.currentTarget,
    [
      "文件 · src/title.ts",
      "选区 · title.ts:2",
      "诊断 · 空标题",
      "图片 · 截图.png",
      "扩展命令 · /review",
    ].map((ref) => [
      ref,
      () => {
        if (ref.startsWith("扩展命令")) byId("draft").value = "/review ";
        else if (!session.refs.includes(ref) && session.refs.length < 4) session.refs.push(ref);
        render();
        byId("draft").focus();
      },
    ]),
  );
for (const [id, options] of [
  ["model", ["Sonnet · 高", "Sonnet · 中", "Codex · 高"]],
  ["permission", ["只读工具", "改动前确认", "自动执行"]],
])
  byId(id).onclick = (e) =>
    menu(
      e.currentTarget,
      options.map((label) => [
        label,
        () => {
          byId(id).textContent = label;
          byId("draft").focus();
        },
      ]),
    );
byId("draft").oninput = drawActions;
byId("draft").onkeydown = (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    submit();
  }
};
byId("scene").onchange = (e) => {
  if (e.target.value === "settings") {
    move("done");
    byId("scene").value = "settings";
    settings();
  } else if (e.target.value === "empty") newSession();
  else {
    session.title = "空标题保存失败";
    session.question = sample;
    session.queue = [];
    move(e.target.value);
  }
};
byId("theme").onchange = (e) => (document.documentElement.dataset.theme = e.target.value);
byId("width").onchange = (e) =>
  document.documentElement.style.setProperty("--width", `${e.target.value}px`);
render();
