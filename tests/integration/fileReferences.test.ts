// 文件引用集成用例：用临时目录和可控 Pi 连接检查文件范围与提交准备。
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { setImmediate as flushIo } from "node:timers/promises";
import { afterEach, expect, test, vi } from "vitest";
import type { HostToWebview } from "../../src/contracts/sidebar";
import { createAttachments, type Attachments } from "../../src/host/vscode/attachments";
import { createChatHost } from "../../src/host/vscode/chatBridge";
import type { PreparedPrompt } from "../../src/session/agentPort";
import { ChatSession } from "../../src/session/chatSession";
import { createSettingsFixture } from "../fixtures/settingsSession";

type FileOperations = Pick<Attachments, "scopeId" | "search" | "preparePrompt">;

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

async function filesFixture() {
  const dir = await mkdtemp(join(tmpdir(), "pi-file-references-"));
  temporary.push(dir);
  const root = join(dir, "main");
  const nested = join(root, "other-root");
  const other = join(dir, "other");
  const files = {
    valid: join(root, "docs", "示例 draft.txt"),
    empty: join(root, "empty.txt"),
    boundary: join(root, "boundary.txt"),
    oversize: join(root, "oversize.txt"),
    binary: join(root, "binary.txt"),
    invalid: join(root, "invalid.txt"),
    folder: join(root, "a-folder"),
    external: join(other, "draft.txt"),
    outsideLink: join(root, "draft-link.txt"),
    nestedFile: join(nested, "draft.txt"),
  };
  const many = Array.from({ length: 22 }, (_, i) =>
    join(root, `many-${String(i).padStart(2, "0")}`),
  );
  await Promise.all(
    [dirname(files.valid), files.folder, other, nested].map((path) =>
      mkdir(path, { recursive: true }),
    ),
  );
  const boundaryText = "文".repeat(10_922) + "xy";
  await Promise.all([
    writeFile(files.valid, "选中前的磁盘内容"),
    writeFile(files.empty, ""),
    writeFile(files.boundary, boundaryText),
    writeFile(files.oversize, `${boundaryText}z`),
    writeFile(files.binary, "你好\0"),
    writeFile(files.invalid, Uint8Array.of(0xc3, 0x28)),
    writeFile(files.external, "根目录之外的内容"),
    writeFile(files.nestedFile, "另一个工作区文件夹的内容"),
    ...many.map((path) => writeFile(path, "")),
  ]);
  return { root, files, many, boundaryText, nested };
}

function fileReferences(fixture: Awaited<ReturnType<typeof filesFixture>>) {
  return createAttachments({
    root: fixture.root,
    findFiles: async () => [...fixture.many.slice().reverse(), ...Object.values(fixture.files)],
    owns: (path) => !path.startsWith(fixture.nested + sep),
  });
}

async function findOne(references: FileOperations, query: string) {
  const items = await references.search(query, new AbortController().signal);
  expect(items).toHaveLength(1);
  return items[0]!;
}

test("文件链接校验实际路径、工作区归属和普通文件类型", async () => {
  const fixture = await filesFixture();
  const refs = fileReferences(fixture);
  await symlink(fixture.files.external, fixture.files.outsideLink);
  expect(await refs.resolveFileLink("docs/示例%20draft.txt:2")).toEqual({
    file: fixture.files.valid,
    line: 2,
  });
  for (const path of [
    fixture.files.outsideLink,
    fixture.files.external,
    fixture.files.folder,
    fixture.files.nestedFile,
    "../other/draft.txt",
    "command:test",
  ]) {
    await expect(refs.resolveFileLink(path)).rejects.toThrow();
  }
});

test("FILES-01 搜索仅交付根目录文件，发送重新读盘并校验文本上限", async () => {
  const fixture = await filesFixture();
  const references = fileReferences(fixture);
  const { files, boundaryText } = fixture;
  const signal = new AbortController().signal;
  expect(await references.search("a-folder", signal)).toEqual([]);
  const many = await references.search("MANY-", signal);
  expect(many.map(({ path }) => path)).toEqual(
    Array.from({ length: 20 }, (_, i) => `many-${String(i).padStart(2, "0")}`),
  );
  const chosen = await findOne(references, "DraFt");
  expect(chosen.path).toBe("docs/示例 draft.txt");
  expect(await findOne(references, "docs/示例")).toEqual(chosen);
  expect(chosen.id).not.toBe(chosen.path);
  const latest = "\ufeff保存后\r\n文本包含 ```\n";
  await writeFile(files.valid, latest);
  const { text } = await references.preparePrompt("请看这个文件", [chosen.id]);
  expect(text).toContain(JSON.stringify(chosen.path));
  expect(text).toContain(latest);
  expect(text).not.toContain(files.valid);
  expect(text).not.toContain("选中前的磁盘内容");

  const boundary = await findOne(references, "boundary.txt");
  const empty = await findOne(references, "empty.txt");
  const { text: prompt } = await references.preparePrompt("核对文本", [boundary.id, empty.id]);
  expect(prompt).toContain(boundaryText);
  expect(prompt).toContain('"empty.txt"\n```\n\n```');
  for (const [path, reason] of [
    ["oversize.txt", "32 KiB"],
    ["invalid.txt", "UTF-8"],
    ["binary.txt", "文本"],
  ]) {
    const item = await findOne(references, path);
    await expect(references.preparePrompt("请看", [item.id])).rejects.toThrow(path);
    await expect(references.preparePrompt("请看", [item.id])).rejects.toThrow(reason);
  }
  await expect(references.preparePrompt("请看", ["../other/draft.txt"])).rejects.toThrow("引用");
  await expect(references.preparePrompt("/test", [chosen.id])).rejects.toThrow("移除引用");
  await expect(references.preparePrompt(" \n", [chosen.id])).rejects.toThrow("问题");
  await expect(
    references.preparePrompt(
      "请看",
      many.slice(0, 5).map(({ id }) => id),
    ),
  ).rejects.toThrow("4");
  await rm(files.valid);
  await expect(references.preparePrompt("请看", [chosen.id])).rejects.toThrow(chosen.path);
  await mkdir(files.valid);
  await expect(references.preparePrompt("请看", [chosen.id])).rejects.toThrow("普通文件");
});

test.skipIf(process.platform === "win32")("FILES-01 搜索和发送都拒绝指向根外的链接", async () => {
  const fixture = await filesFixture();
  const references = fileReferences(fixture);
  const { files } = fixture;
  await symlink(files.external, files.outsideLink);
  const chosen = await findOne(references, "draft");
  expect(chosen.path).toBe("docs/示例 draft.txt");
  await rm(files.valid);
  await symlink(files.external, files.valid);
  await expect(references.preparePrompt("请看", [chosen.id])).rejects.toThrow(chosen.path);
  await expect(references.preparePrompt("请看", [chosen.id])).rejects.toThrow("工作区");
  expect(await references.search("draft", new AbortController().signal)).toEqual([]);
});

function createFixture(attachments: FileOperations) {
  const sent: string[] = [];
  const fixture = createSettingsFixture((text) => sent.push(text));
  const session = new ChatSession({
    workspace: { name: "workspace", path: "/workspace" },
    initialTarget: { kind: "file", path: "/sessions/a.jsonl" },
    openPort: () => fixture.port,
    remember: () => {},
  });
  const deps = {
    session,
    attachments: {
      ...attachments,
      resolveFileLink: vi.fn(),
      diagnosticPath: vi.fn(),
      addDiagnostic: vi.fn(),
      addSelection: vi.fn(),
      addImage: vi.fn(),
      addPastedImage: vi.fn(),
      imagePreview: vi.fn(),
      locateSelection: vi.fn(),
    },
    pickImage: async () => undefined,
    pickDiagnostic: async () => undefined,
    readSelection: () => undefined,
    openSelection: async () => {},
    openPiTerminal: () => {},
    writeClipboard: async () => {},
    openFile: async () => {},
    openWritePreview: async () => {},
    showQuickPick: async () => undefined,
    showInformationMessage: () => {},
  };
  const host = createChatHost(deps);
  const bind = () => {
    const messages: HostToWebview[] = [];
    const binding = host.bind((message) => messages.push(message));
    return {
      binding,
      messages,
      prompt(requestId: string, text = "请核对文件", referenceIds = ["host-file"]) {
        binding.receive({ type: "prompt", requestId, text, referenceIds });
      },
      search(requestId: string, scopeId = "workspace-files") {
        binding.receive({ type: "search_files", requestId, scopeId, query: "sample" });
      },
    };
  };
  const connect = async () => {
    const ready = session.connect();
    const port = fixture.connections.at(-1)!;
    port.resolveState();
    await flushIo();
    port.resolveEntries();
    await ready;
    return port;
  };
  return { session, sent, bind, connect };
}

const scopeId = "workspace-files";
const reference = { kind: "file", id: "host-file", path: "sample.txt" } as const;

test("FILES-02 候选只回发起绑定，新查询和解绑取消旧查询", async () => {
  const searches: Array<{ signal: AbortSignal; resolve: (items: [typeof reference]) => void }> = [];
  const fixture = createFixture({
    scopeId,
    search: (_query, signal) => new Promise((resolve) => searches.push({ signal, resolve })),
    preparePrompt: async (text) => ({ text }),
  });
  await fixture.connect();
  const a = fixture.bind();
  const b = fixture.bind();
  try {
    a.binding.receive({ type: "ready" });
    b.binding.receive({ type: "ready" });
    expect(a.messages).toContainEqual({ type: "reference_scope", scopeId });
    a.search("wrong-scope", "other-workspace");
    expect(searches).toHaveLength(0);
    a.search("old");
    a.search("new");
    expect(searches).toHaveLength(2);
    expect(searches[0]!.signal.aborted).toBe(true);
    searches[1]!.resolve([reference]);
    searches[0]!.resolve([reference]);
    await flushIo();
    expect(a.messages.filter((message) => message.type === "file_search_result")).toEqual([
      { type: "file_search_result", requestId: "new", scopeId, items: [reference] },
    ]);
    expect(b.messages).not.toContainEqual(expect.objectContaining({ type: "file_search_result" }));
    a.search("abandoned");
    a.binding.dispose();
    expect(searches[2]!.signal.aborted).toBe(true);
    searches[2]!.resolve([reference]);
    await flushIo();
    expect(a.messages).not.toContainEqual(expect.objectContaining({ requestId: "abandoned" }));
  } finally {
    a.binding.dispose();
    b.binding.dispose();
    fixture.session.dispose();
  }
});

test("FILES-02 读盘期间拒绝第二次提交，失败释放会话并可重试", async () => {
  const read = Promise.withResolvers<PreparedPrompt>();
  const fixture = createFixture({
    scopeId,
    search: async () => [],
    preparePrompt: (_text, referenceIds) => {
      expect(referenceIds).toEqual([reference.id]);
      return read.promise;
    },
  });
  const port = await fixture.connect();
  const a = fixture.bind();
  const b = fixture.bind();
  try {
    a.prompt("first");
    expect(fixture.session.getSnapshot().status.phase).toBe("working");
    b.prompt("second", "试图重复提交", []);
    await flushIo();
    expect(fixture.sent).toEqual([]);
    expect(b.messages).toContainEqual(
      expect.objectContaining({ type: "prompt_result", requestId: "second", accepted: false }),
    );
    read.reject(new Error("sample.txt 已删除"));
    await flushIo();
    expect(a.messages).toContainEqual({
      type: "prompt_result",
      requestId: "first",
      accepted: false,
      error: "sample.txt 已删除",
    });
    expect(b.messages).not.toContainEqual(expect.objectContaining({ requestId: "first" }));
    expect(fixture.session.getSnapshot().status.actions.canPrompt).toBe(true);

    a.prompt("retry", "文件已重新选好", []);
    expect(fixture.sent).toEqual(["文件已重新选好"]);
    port.resolvePrompt(false);
    await flushIo();
    expect(a.messages).toContainEqual({
      type: "prompt_result",
      requestId: "retry",
      accepted: true,
    });
  } finally {
    a.binding.dispose();
    b.binding.dispose();
    fixture.session.dispose();
  }
});

test.each(["binding", "connection", "session"])(
  "FILES-02 等待读盘时 %s 改变，旧提问不会发给 Pi",
  async (change) => {
    const read = Promise.withResolvers<PreparedPrompt>();
    const fixture = createFixture({
      scopeId,
      search: async () => [],
      preparePrompt: () => read.promise,
    });
    const port = await fixture.connect();
    const a = fixture.bind();
    try {
      a.prompt("stale");
      expect(fixture.session.getSnapshot().status.phase).toBe("working");
      if (change === "binding") a.binding.dispose();
      else if (change === "connection") port.emit({ type: "process_exit", message: "连接已退出" });
      else port.emit({ type: "state", state: { ...port.state(), sessionId: "another-session" } });
      read.resolve({ text: "不得发出这条旧提问" });
      await flushIo();
      expect(fixture.sent).toEqual([]);
      expect(fixture.session.getSnapshot().status.phase).toBe(
        change === "connection" ? "offline" : "idle",
      );
      if (change === "binding") expect(a.messages).toEqual([]);
      else
        expect(a.messages).toContainEqual(
          expect.objectContaining({ requestId: "stale", accepted: false }),
        );
    } finally {
      a.binding.dispose();
      fixture.session.dispose();
    }
  },
);
