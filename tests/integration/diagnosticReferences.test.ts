// 诊断引用集成用例：从侧栏添加快照并核对送入会话的正文。
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate as flushIo } from "node:timers/promises";
import { expect, test, vi } from "vitest";
import type { HostToWebview, SidebarDiagnosticReference } from "../../src/contracts/sidebar";
import { createAttachments } from "../../src/host/vscode/attachments";
import { createChatHost, type ChatHostDependencies } from "../../src/host/vscode/chatBridge";
import { ChatSession } from "../../src/session/chatSession";
import { createSettingsFixture } from "../fixtures/settingsSession";

test("DIAGNOSTIC-01 同位置同消息的警告和错误按添加顺序独立发送", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-diagnostics-"));
  const file = join(root, "fixture.ts");
  const sent: string[] = [];
  const fixture = createSettingsFixture((text) => sent.push(text));
  const session = new ChatSession({
    workspace: { name: "fixture", path: root },
    initialTarget: { kind: "file", path: "/sessions/a.jsonl" },
    openPort: () => fixture.port,
    remember: () => {},
  });
  try {
    await writeFile(file, "磁盘内容");
    const ready = session.connect();
    const port = fixture.connections.at(-1)!;
    port.resolveState();
    await flushIo();
    port.resolveEntries();
    await ready;
    let severity: "Warning" | "Error" = "Warning";
    const references: SidebarDiagnosticReference[] = [];
    const attachments = createAttachments({ root, owns: () => true, findFiles: async () => [] });
    const { scopeId } = attachments;
    const pickDiagnostic = vi.fn<ChatHostDependencies["pickDiagnostic"]>(async () => ({
      file,
      startLine: 1,
      endLine: 1,
      severity,
      message: "请检查此表达式",
      codeText: `未保存的${severity}代码`,
    }));
    const replies: HostToWebview[] = [];
    const binding = createChatHost({
      session,
      attachments,
      pickDiagnostic,
      pickImage: async () => undefined,
      readSelection: () => undefined,
      openSelection: async () => {},
      openPiTerminal: () => {},
      openFile: async () => {},
      openWritePreview: async () => {},
      showInputBox: async () => undefined,
      showQuickPick: async () => undefined,
      showInformationMessage: vi.fn(),
    }).bind((message) => {
      replies.push(message);
      if (message.type === "diagnostic_added") references.push(message.reference);
    });
    const attach = (requestId: string) =>
      binding.receive({ type: "attach_diagnostic", requestId, scopeId });
    attach("warn");
    attach("double-click");
    binding.receive({ type: "prompt", text: "立即发送", referenceIds: [], requestId: "early" });
    expect(pickDiagnostic).toHaveBeenCalledTimes(1);
    expect(replies).toContainEqual(
      expect.objectContaining({ type: "prompt_result", requestId: "early", accepted: false }),
    );
    expect(sent).toEqual([]);
    await vi.waitFor(() => expect(references.map((r) => r.severity)).toEqual(["Warning"]));
    severity = "Error";
    attach("error");
    await vi.waitFor(() => expect(references.map((r) => r.severity)).toEqual(["Warning", "Error"]));
    expect(replies).toContainEqual({
      type: "diagnostic_added",
      requestId: "error",
      scopeId,
      reference: references[1],
    });
    pickDiagnostic.mockResolvedValueOnce(undefined);
    attach("cancel");
    await vi.waitFor(() =>
      expect(replies).toContainEqual({ type: "diagnostic_settled", requestId: "cancel", scopeId }),
    );
    pickDiagnostic.mockRejectedValueOnce(new Error("文件已经变化"));
    attach("fail");
    await vi.waitFor(() =>
      expect(replies).toContainEqual({
        type: "diagnostic_settled",
        requestId: "fail",
        scopeId,
        error: "文件已经变化",
      }),
    );
    const referenceIds = references.map((r) => r.id);
    expect(new Set(referenceIds).size).toBe(2);
    binding.receive({ type: "prompt", text: "为什么？", referenceIds, requestId: "q" });
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatch(
      /为什么？[\s\S]*fixture\.ts:1[\s\S]*Warning[\s\S]*请检查此表达式[\s\S]*未保存的Warning代码[\s\S]*fixture\.ts:1[\s\S]*Error[\s\S]*请检查此表达式[\s\S]*未保存的Error代码/u,
    );
    port.resolvePrompt(true);
    binding.dispose();
  } finally {
    session.dispose();
    await rm(root, { recursive: true, force: true });
  }
});
