// 宿主契约测试：在工作台替身里验证消息校验和快照交付。
import { expect, test, vi } from "vitest";
import type { HostToWebview, WebviewToHost } from "../../src/contracts/sidebar";
import { createChatHost } from "../../src/host/vscode/chatBridge";
import { ChatSession } from "../../src/session/chatSession";
import { createSettingsFixture } from "../fixtures/settingsSession";

/** 只提供桥接用到的 VS Code 能力，避免测试依赖编辑器。 */
function fakeVscode() {
  const messages: unknown[] = [];
  const quickPick = vi.fn<() => Promise<Record<string, unknown> | undefined>>();
  return {
    messages,
    quickPick,
    api: {
      showQuickPick: quickPick,
      showInformationMessage: vi.fn(),
      writeClipboard: vi.fn<(text: string) => Promise<void>>().mockResolvedValue(),
    },
  };
}

test("HOST-01 只接受合法动作并把快照交给页面", async () => {
  const fixture = createSettingsFixture();
  const session = new ChatSession({
    workspace: { name: "fixture", path: "/workspace" },
    initialTarget: { kind: "file", path: "/sessions/a.jsonl" },
    openPort: () => fixture.port,
    remember: () => {},
  });
  const vscode = fakeVscode();
  const plugins = {
    read: vi.fn(async () => ({ workspaceAvailable: true, packages: [] })),
    install: vi.fn(async () => ({ workspaceAvailable: true, packages: [] })),
    remove: vi.fn(async () => ({ workspaceAvailable: true, packages: [] })),
    update: vi.fn(async () => ({ workspaceAvailable: true, packages: [] })),
  };
  const host = createChatHost({
    session,
    plugins,
    attachments: undefined,
    pickImage: async () => undefined,
    ...vscode.api,
    pickDiagnostic: async () => undefined,
    readSelection: () => undefined,
    openSelection: async () => {},
    openPiTerminal: () => undefined,
    openFile: async () => {},
    openWritePreview: async () => {},
  });
  const first: HostToWebview[] = [];
  const binding = host.bind((message) => first.push(message));

  try {
    expect(fixture.connections).toHaveLength(1);
    expect(first).toEqual([]);
    binding.receive({ type: "ready" });
    expect(first[0]).toMatchObject({ type: "snapshot", status: { phase: "starting" } });
    binding.receive({ type: "ready" });
    expect(fixture.connections).toHaveLength(1);
    fixture.connections[0]!.resolveState();
    await new Promise((resolve) => setImmediate(resolve));
    fixture.connections[0]!.resolveEntries();
    await new Promise((resolve) => setImmediate(resolve));
    expect(first[0]?.type).toBe("snapshot");

    // 缺少必填字段的提问和设置都不应触发会话操作。
    binding.receive({ type: "prompt" } as unknown as WebviewToHost);
    binding.receive({ type: "set_model", requestId: "s" } as unknown as WebviewToHost);
    binding.receive({ type: "install_plugin", requestId: "p", source: "", scope: "user" });
    binding.receive({
      type: "remove_plugin",
      requestId: "p",
      source: "npm:x",
      scope: "other",
    } as unknown as WebviewToHost);
    binding.receive({ type: "dialog", value: null } as unknown as WebviewToHost);
    expect(first.filter((message) => message.type === "prompt_result")).toEqual([]);
    expect(plugins.install).not.toHaveBeenCalled();
    expect(plugins.remove).not.toHaveBeenCalled();

    binding.receive({
      type: "copy_code",
      requestId: "invalid",
      text: null,
    } as unknown as WebviewToHost);
    expect(vscode.api.writeClipboard).not.toHaveBeenCalled();
    const code = "  if x < 2:\n\n    return '&amp;'";
    binding.receive({ type: "copy_code", requestId: "copy", text: code });
    await Promise.resolve();
    expect(vscode.api.writeClipboard).toHaveBeenCalledWith(code);
    expect(first).toContainEqual({ type: "copy_code_result", requestId: "copy", ok: true });
    vscode.api.writeClipboard.mockRejectedValueOnce(new Error("无法写入剪贴板"));
    binding.receive({ type: "copy_code", requestId: "retry", text: code });
    await Promise.resolve();
    expect(first).toContainEqual({ type: "copy_code_result", requestId: "retry", ok: false });

    binding.receive({ type: "read_plugins", requestId: "plugins-read" });
    await new Promise((resolve) => setImmediate(resolve));
    expect(first).toContainEqual({
      type: "plugins_result",
      requestId: "plugins-read",
      ok: true,
      plugins: { workspaceAvailable: true, packages: [] },
    });

    binding.receive({
      type: "install_plugin",
      requestId: "plugins-install",
      source: "  npm:@example/pi-tools  ",
      scope: "project",
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(plugins.install).toHaveBeenCalledWith("npm:@example/pi-tools", "project");

    expect(session.getSnapshot().status.pluginsPending).toBe(true);
    binding.receive({ type: "apply_plugins", requestId: "apply" });
    await new Promise((resolve) => setImmediate(resolve));
    expect(fixture.connections).toHaveLength(2);
    fixture.connections[1]!.resolveState();
    await new Promise((resolve) => setImmediate(resolve));
    fixture.connections[1]!.resolveEntries();
    await new Promise((resolve) => setImmediate(resolve));
    expect(session.getSnapshot().status.pluginsPending).toBeFalsy();
    expect(first).toContainEqual({
      type: "plugins_applied",
      requestId: "apply",
      ok: true,
      commands: [],
    });

    binding.receive({ type: "rename_session", sessionId: "different-session", name: "过期请求" });
    expect(fixture.connections[1]!.calls).not.toContain("set_session_name");
    binding.receive({
      type: "rename_session",
      sessionId: session.getSnapshot().status.session!.id,
      name: "新标题",
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(fixture.connections[1]!.calls).toContain("set_session_name");
  } finally {
    binding.dispose();
    session.dispose();
  }
});
