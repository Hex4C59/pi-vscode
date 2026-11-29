// 工作台诊断边界：用真实文件和模拟标签组核对选择器打开前的检查。
import { mkdtemp, mkdir, writeFile, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect, test, vi } from "vitest";
import type * as vscode from "vscode";
import { PiChatView } from "../../src/host/vscode/chatView";
import { createChatHost } from "../../src/host/vscode/chatBridge";
import type { PiPlugins } from "../../src/host/pi/piPlugins";
import type { ChatSession } from "../../src/session/chatSession";

const api = vi.hoisted(() => ({
  window: {
    activeTextEditor: undefined as unknown,
    visibleTextEditors: [] as unknown[],
    onDidChangeActiveTextEditor: vi.fn(() => ({ dispose: vi.fn() })),
    tabGroups: { activeTabGroup: { viewColumn: 2 } },
    showQuickPick: vi.fn(),
  },
  workspace: {
    getWorkspaceFolder: vi.fn(),
    registerTextDocumentContentProvider: vi.fn(() => ({ dispose: vi.fn() })),
  },
  Uri: { file: (fsPath: string) => ({ fsPath }) },
  languages: { getDiagnostics: vi.fn(() => []) },
}));
vi.mock("vscode", () => api);
vi.mock("../../src/host/vscode/chatBridge", () => ({ createChatHost: vi.fn() }));

test.skipIf(process.platform === "win32")(
  "DIAGNOSTIC-05 分栏保留的编辑器与根外链接不会进入诊断选择",
  async () => {
    const parent = await mkdtemp(join(tmpdir(), "diag-editor-"));
    const root = join(parent, "root");
    const file = join(root, "link.ts");
    try {
      await mkdir(root);
      await writeFile(join(parent, "outside.ts"), "");
      await symlink(join(parent, "outside.ts"), file);
      const folder = { uri: { fsPath: root, toString: () => root } } as vscode.WorkspaceFolder;
      const editor = {
        viewColumn: 1,
        selection: { active: { line: 0 } },
        document: { uri: { scheme: "file", fsPath: file }, isClosed: false, version: 1 },
      };
      api.workspace.getWorkspaceFolder.mockReturnValue(folder);
      api.window.activeTextEditor = editor;
      api.window.visibleTextEditors = [editor];
      const view = new PiChatView(
        folder.uri,
        folder,
        { dispose: vi.fn() } as unknown as ChatSession,
        {} as PiPlugins,
        () => {},
      );
      api.window.activeTextEditor = undefined;
      const pick = vi.mocked(createChatHost).mock.lastCall![0].pickDiagnostic;
      await expect(pick()).rejects.toThrow("活动");
      api.window.activeTextEditor = editor;
      api.window.tabGroups.activeTabGroup.viewColumn = 1;
      await expect(pick()).rejects.toThrow("工作区");
      expect(api.languages.getDiagnostics).not.toHaveBeenCalled();
      view.dispose();
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);
