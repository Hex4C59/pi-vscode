// 粘贴截图集成用例：验证页面消息、宿主校验和保留的图片字节。
import { tmpdir } from "node:os";
import { expect, test, vi } from "vitest";
import type { HostToWebview, WebviewToHost } from "../../src/contracts/sidebar";
import { createAttachments } from "../../src/host/vscode/attachments";
import { createChatHost } from "../../src/host/vscode/chatBridge";
import { ChatSession } from "../../src/session/chatSession";
import { pixelPng } from "../fixtures/imageAttachment";
import { createSettingsFixture } from "../fixtures/settingsSession";

type PasteResult = Extract<HostToWebview, { type: "paste_image_result" }>;

function fixture() {
  const root = tmpdir();
  const attachments = createAttachments({ root, findFiles: async () => [], owns: () => false });
  const session = new ChatSession({
    workspace: { name: "fixture", path: root },
    initialTarget: { kind: "continue" },
    openPort: () => createSettingsFixture().port,
    remember: () => {},
  });
  const host = createChatHost({
    session,
    attachments,
    async pickImage() {
      return undefined;
    },
    pickDiagnostic: async () => undefined,
    readSelection: () => undefined,
    openSelection: async () => {},
    openPiTerminal: () => {},
    openFile: async () => {},
    openWritePreview: async () => {},
    showInputBox: async () => undefined,
    showQuickPick: async () => undefined,
    showInformationMessage: () => {},
  });
  return { session, host, attachments, scopeId: attachments.scopeId };
}

function page(f: ReturnType<typeof fixture>) {
  const messages: HostToWebview[] = [];
  const binding = f.host.bind((message) => messages.push(message));
  const results = () => messages.filter((message) => message.type === "paste_image_result");
  return {
    binding,
    results,
    paste(requestId: string, bytes: unknown, retainedImageId?: string, scopeId = f.scopeId) {
      binding.receive({
        type: "paste_image",
        requestId,
        scopeId,
        bytes,
        retainedImageId,
      } as unknown as WebviewToHost);
      return results().find((result) => result.requestId === requestId);
    },
    async preview(id: string) {
      const replies = () => messages.filter((message) => message.type === "image_preview_result");
      const count = replies().length;
      binding.receive({ type: "image_preview", id });
      await vi.waitFor(() => expect(replies(), "应收到图片预览结果").toHaveLength(count + 1));
      return replies().at(-1)!;
    },
  };
}

function bufferOf(bytes: Buffer) {
  return Uint8Array.from(bytes).buffer;
}

function referenceFrom(result: PasteResult | undefined) {
  expect(result, "宿主应返回剪贴板图片引用").toMatchObject({ ok: true });
  return (result as Extract<PasteResult, { ok: true }>).reference;
}

test("PASTE-01 宿主签发快照并只回发起页，格式或大小错误保留当前截图", async () => {
  const f = fixture();
  const origin = page(f);
  const other = page(f);
  try {
    const png = pixelPng();
    const bytes = bufferOf(png);
    expect(origin.paste("foreign", bytes, undefined, "other-host")).toBeUndefined();
    const added = origin.paste("paste", bytes);
    const { id } = referenceFrom(added);
    expect(added).toEqual({
      type: "paste_image_result",
      scopeId: f.scopeId,
      requestId: "paste",
      ok: true,
      reference: { kind: "image", id, name: "剪贴板截图" },
    });
    expect(other.results()).toEqual([]);
    new Uint8Array(bytes).fill(0);
    // 预览读的是粘贴时保存的快照，不随调用方改动的字节变化。
    expect(await origin.preview(id)).toEqual({
      type: "image_preview_result",
      id,
      preview: `data:image/png;base64,${png.toString("base64")}`,
    });
    expect(origin.paste("bad-binary", [1, 2], id)).toMatchObject({ ok: false });
    expect(origin.paste("bad-format", bytes, id)).toMatchObject({
      ok: false,
      error: expect.stringContaining("PNG 或 JPEG"),
    });
    expect(origin.paste("too-large", new ArrayBuffer(5 * 1024 * 1024 + 1), id)).toMatchObject({
      ok: false,
      error: expect.stringContaining("5 MiB"),
    });
    expect(await f.attachments.preparePrompt("请解释截图", [id])).toEqual({
      text: "请解释截图",
      images: [{ type: "image", mimeType: "image/png", data: png.toString("base64") }],
    });
  } finally {
    origin.binding.dispose();
    other.binding.dispose();
    f.session.dispose();
  }
});

test("PASTE-02 页面在换图时关闭，重开仍能使用原截图并淘汰未保留的字节", async () => {
  const f = fixture();
  const origin = page(f);
  const restored = page(f);
  try {
    const first = referenceFrom(origin.paste("first", bufferOf(pixelPng(1, 2, 3))));
    const second = referenceFrom(origin.paste("second", bufferOf(pixelPng(4, 5, 6)), first.id));
    origin.binding.dispose();
    const prepared = () => f.attachments.preparePrompt("还是看这张", [first.id]);
    expect((await prepared()).images?.[0]?.data).toBe(pixelPng(1, 2, 3).toString("base64"));
    referenceFrom(restored.paste("third", bufferOf(pixelPng(7, 8, 9)), first.id));
    expect((await prepared()).images?.[0]?.data).toBe(pixelPng(1, 2, 3).toString("base64"));
    await expect(f.attachments.preparePrompt("已丢弃的图片", [second.id])).rejects.toThrow(
      "引用已失效",
    );
  } finally {
    origin.binding.dispose();
    restored.binding.dispose();
    f.session.dispose();
  }
});
