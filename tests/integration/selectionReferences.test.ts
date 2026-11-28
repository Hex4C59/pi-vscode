// 选区集成用例：核对宿主签发的元数据、跳转和工作区边界。
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate as flushIo } from "node:timers/promises";
import { expect, test, vi } from "vitest";
import { createAttachments } from "../../src/host/vscode/attachments";
import { createChatHost } from "../../src/host/vscode/chatBridge";
import type { SelectionLocation, SelectionSnapshot } from "../../src/host/vscode/selection";
import { ChatSession } from "../../src/session/chatSession";
import { createSettingsFixture } from "../fixtures/settingsSession";

function source(root: string, owns: (file: string) => boolean = () => true) {
  const file = join(root, "fixture.txt");
  const snapshot = {
    file,
    start: { line: 1, character: 2 },
    end: { line: 3, character: 0 },
    text: "未保存\n选区\n",
  };
  const attachments = createAttachments({ root, owns, findFiles: async () => [file] });
  return { file, snapshot, attachments };
}

test("SELECTION-01 选区元数据只回发起绑定，重开后可按 ID 跳转", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-selection-host-"));
  const fixture = createSettingsFixture();
  const session = new ChatSession({
    workspace: { name: "fixture", path: root },
    initialTarget: { kind: "file", path: "/sessions/a.jsonl" },
    openPort: () => fixture.port,
    remember: () => {},
  });
  try {
    const { file, snapshot, attachments } = source(root);
    await writeFile(file, "磁盘内容");
    const openSelection = vi
      .fn<(location: SelectionLocation) => Promise<void>>()
      .mockResolvedValue(undefined);
    const showInformationMessage = vi.fn();
    const readSelection = vi.fn<() => SelectionSnapshot | undefined>().mockReturnValue(snapshot);
    const host = createChatHost({
      session,
      attachments,
      pickImage: async () => undefined,
      pickDiagnostic: async () => undefined,
      readSelection,
      openSelection,
      showInformationMessage,
      showInputBox: async () => undefined,
      showQuickPick: async () => undefined,
      openPiTerminal: () => {},
      openFile: async () => {},
      openWritePreview: async () => {},
    });
    const received = vi.fn();
    const a = host.bind(received);
    const otherMessages: unknown[] = [];
    const b = host.bind((message) => otherMessages.push(message));
    a.receive({ type: "attach_selection" });
    await vi.waitFor(() => expect(received).toHaveBeenCalledTimes(1));
    expect(received).toHaveBeenCalledWith({
      type: "selection_added",
      scopeId: attachments.scopeId,
      reference: {
        kind: "selection",
        id: expect.any(String),
        path: "fixture.txt",
        startLine: 2,
        endLine: 3,
      },
    });
    const { reference } = received.mock.calls[0]![0];
    expect(otherMessages).toEqual([]);
    a.dispose();

    const open = (id: string) => b.receive({ type: "open_reference", id });
    open(reference.id);
    await vi.waitFor(() => expect(openSelection).toHaveBeenCalledTimes(1));
    expect(openSelection).toHaveBeenCalledWith({ file, start: snapshot.start, end: snapshot.end });

    const [candidate] = await attachments.search("fixture", new AbortController().signal);
    open(candidate!.id);
    open(file);
    await vi.waitFor(() => expect(showInformationMessage).toHaveBeenCalledTimes(2));
    expect(openSelection).toHaveBeenCalledTimes(1);
    readSelection.mockReturnValue(undefined);
    b.receive({ type: "attach_selection" });
    await vi.waitFor(() => expect(showInformationMessage).toHaveBeenCalledTimes(3));
    expect(otherMessages).toEqual([]);
    b.dispose();

    await rm(file);
    expect((await attachments.preparePrompt("问题", [reference.id])).text).toContain(snapshot.text);
    await expect(attachments.locateSelection(reference.id)).rejects.toThrow("fixture.txt");
    const restarted = source(root);
    await expect(restarted.attachments.preparePrompt("问题", [reference.id])).rejects.toThrow(
      "引用",
    );
  } finally {
    session.dispose();
    await flushIo();
    await rm(root, { recursive: true, force: true });
  }
});

test("SELECTION-02 拒绝其他工作区文件、根外链接和超限选区", async () => {
  const dir = await mkdtemp(join(tmpdir(), "pi-selection-boundary-"));
  try {
    const root = join(dir, "main");
    const nested = join(root, "nested");
    const outside = join(dir, "outside.txt");
    const nestedFile = join(nested, "foreign.txt");
    await mkdir(nested, { recursive: true });
    const { file, snapshot, attachments } = source(root, (path) => path !== nestedFile);
    await Promise.all([file, outside, nestedFile].map((path) => writeFile(path, "code")));
    for (const sourceFile of [outside, nestedFile]) {
      await expect(attachments.addSelection({ ...snapshot, file: sourceFile })).rejects.toThrow(
        "工作区",
      );
    }
    if (process.platform !== "win32") {
      const link = join(root, "linked.txt");
      await symlink(outside, link);
      await expect(attachments.addSelection({ ...snapshot, file: link })).rejects.toThrow("工作区");
      const ref = await attachments.addSelection(snapshot);
      await rm(file);
      await symlink(outside, file);
      await expect(attachments.locateSelection(ref.id)).rejects.toThrow("工作区");
      expect((await attachments.preparePrompt("问题", [ref.id])).text).toContain(snapshot.text);
      await rm(file);
      await writeFile(file, "code");
    }
    const boundary = "文".repeat(10_922) + "xy";
    await expect(attachments.addSelection({ ...snapshot, text: boundary })).resolves.toMatchObject({
      kind: "selection",
    });
    await expect(attachments.addSelection({ ...snapshot, text: `${boundary}z` })).rejects.toThrow(
      "32 KiB",
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
