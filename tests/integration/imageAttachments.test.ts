// 图片附件集成用例：从页面选择到会话发送，检查字节、范围和错误回执。
import { mkdtemp, mkdir, rm, truncate, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate as flushIo } from "node:timers/promises";
import { expect, test, vi } from "vitest";
import type { HostToWebview } from "../../src/contracts/sidebar";
import { createAttachments } from "../../src/host/vscode/attachments";
import { createChatHost } from "../../src/host/vscode/chatBridge";
import type { AgentImage } from "../../src/session/agentPort";
import { ChatSession } from "../../src/session/chatSession";
import { pixelJpeg, pixelPng } from "../fixtures/imageAttachment";
import { createSettingsFixture } from "../fixtures/settingsSession";

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), "pi-image-attachments-"));
  const root = join(directory, "workspace");
  await mkdir(root);
  const path = join(directory, "截图.png");
  await writeFile(path, pixelPng());
  const attachments = createAttachments({ root, findFiles: async () => [], owns: () => false });
  const runtime = createSettingsFixture();
  const sent: Array<{ text: string; images?: AgentImage[] }> = [];
  const session = new ChatSession({
    workspace: { name: "workspace", path: root },
    initialTarget: { kind: "file", path: "/sessions/a.jsonl" },
    openPort: () => ({
      open(onEvent) {
        return {
          ...runtime.port.open(onEvent),
          async submitPrompt(text: string, images?: AgentImage[]) {
            sent.push({ text, images });
            return "started" as const;
          },
        };
      },
    }),
    remember: () => {},
  });
  let chosen: string | undefined = path;
  const dependencies = {
    session,
    attachments,
    pickImage: async () => chosen,
    pickDiagnostic: async () => undefined,
    readSelection: () => undefined,
    openSelection: async () => {},
    openPiTerminal: () => {},
    openFile: async () => {},
    openWritePreview: async () => {},
    showInputBox: async () => undefined,
    showQuickPick: async () => undefined,
    showInformationMessage: () => {},
  };
  const host = createChatHost(dependencies);
  const messages: HostToWebview[] = [];
  const otherMessages: HostToWebview[] = [];
  const binding = host.bind((message) => messages.push(message));
  const other = host.bind((message) => otherMessages.push(message));
  const connecting = session.connect();
  const connection = runtime.connections[0]!;
  const modelState = (supportsImages: boolean) => ({ ...connection.state(), supportsImages });
  connection.resolveState(modelState(true));
  await flushIo();
  connection.resolveEntries();
  await connecting;

  const images = () => messages.filter((message) => message.type === "image_added");
  const pick = () => binding.receive({ type: "attach_image" });
  return {
    path,
    sent,
    session,
    scopeId: attachments.scopeId,
    otherMessages,
    images,
    async addImage() {
      const count = images().length;
      chosen = path;
      pick();
      await vi.waitFor(() => expect(images(), "选择后应收到图片标签").toHaveLength(count + 1));
      return images().at(-1)!;
    },
    async preview(id: string) {
      const replies = () => messages.filter((message) => message.type === "image_preview_result");
      const count = replies().length;
      binding.receive({ type: "image_preview", id });
      await vi.waitFor(() => expect(replies(), "应收到图片预览结果").toHaveLength(count + 1));
      return replies().at(-1)!;
    },
    async cancelPicker() {
      chosen = undefined;
      pick();
      await flushIo();
    },
    changeModel(supportsImages: boolean) {
      connection.emit({ type: "state", state: modelState(supportsImages) });
    },
    async submit(requestId: string, text: string, referenceIds: string[]) {
      binding.receive({ type: "prompt", requestId, text, referenceIds });
      const reply = () =>
        messages.find(
          (message) => message.type === "prompt_result" && message.requestId === requestId,
        );
      await vi.waitFor(() => expect(reply(), "应给发起页面发送回执").toBeDefined());
      return reply();
    },
    async close() {
      binding.dispose();
      other.dispose();
      session.dispose();
      await rm(directory, { force: true, recursive: true });
    },
  };
}

test("IMAGE-01 只发送宿主签发的图片，保留发送时的字节及 MIME", async () => {
  const f = await fixture();
  try {
    const selected = await f.addImage();
    const { id } = selected.reference;
    expect(selected).toEqual({
      type: "image_added",
      scopeId: f.scopeId,
      reference: { kind: "image", id, name: "截图.png" },
    });
    await f.cancelPicker();
    expect(f.images()).toEqual([selected]);
    expect(f.otherMessages).toEqual([]);
    expect(f.sent).toEqual([]);
    expect(await f.submit("foreign", "请看截图", [f.path])).toMatchObject({
      accepted: false,
      error: expect.stringContaining("引用"),
    });
    const newer = await f.addImage();
    expect(await f.submit("multiple", "请看截图", [id, newer.reference.id])).toMatchObject({
      accepted: false,
      error: expect.stringContaining("一张图片"),
    });
    const updated = pixelPng(19, 83, 121);
    await writeFile(f.path, updated);
    expect(await f.submit("image", "请看截图", [newer.reference.id])).toMatchObject({
      accepted: true,
    });
    expect(f.sent).toEqual([
      {
        text: "请看截图",
        images: [{ type: "image", mimeType: "image/png", data: updated.toString("base64") }],
      },
    ]);
    expect(f.session.getSnapshot().entries).toMatchObject([
      { kind: "user", text: "请看截图\n[图片]" },
    ]);
    expect(f.otherMessages).toEqual([]);
  } finally {
    await f.close();
  }
});

test("IMAGE-02 图片错误或文本模型拒绝提交，修正后使用同一附件重试", async () => {
  const f = await fixture();
  try {
    const { reference } = await f.addImage();
    const send = (request: string) => f.submit(request, "问题", [reference.id]);
    await unlink(f.path);
    expect(await send("missing")).toMatchObject({
      accepted: false,
      error: expect.stringContaining("截图.png：文件已删除"),
    });
    await writeFile(f.path, "a screenshot name alone is not an image");
    expect(await send("format")).toMatchObject({
      accepted: false,
      error: expect.stringContaining("PNG 或 JPEG"),
    });
    await writeFile(f.path, pixelPng());
    await truncate(f.path, 5 * 1024 * 1024 + 1);
    expect(await send("large")).toMatchObject({
      accepted: false,
      error: expect.stringContaining("5 MiB"),
    });
    await writeFile(f.path, pixelPng());
    f.changeModel(false);
    expect(await send("text-only")).toMatchObject({
      accepted: false,
      error: expect.stringContaining("模型不支持图片"),
    });
    expect(f.sent).toEqual([]);
    expect(f.session.getSnapshot().entries).toEqual([]);
    expect(f.session.getSnapshot().status.phase).toBe("idle");
    f.changeModel(true);
    expect(await send("retry")).toMatchObject({ accepted: true });
    expect(f.sent).toHaveLength(1);
  } finally {
    await f.close();
  }
});

test("IMAGE-03 5 MiB 的 JPEG 以文件头识别并完整发送", async () => {
  const f = await fixture();
  try {
    const { reference } = await f.addImage();
    const bytes = Buffer.alloc(5 * 1024 * 1024);
    pixelJpeg().copy(bytes);
    await writeFile(f.path, bytes);
    expect(await f.submit("jpeg", "请看照片", [reference.id])).toMatchObject({ accepted: true });
    expect(f.sent).toEqual([
      {
        text: "请看照片",
        images: [{ type: "image", mimeType: "image/jpeg", data: bytes.toString("base64") }],
      },
    ]);
  } finally {
    await f.close();
  }
});

test("IMAGE-04 页面按引用取回预览，文件更新后重新读取", async () => {
  const f = await fixture();
  try {
    const { reference } = await f.addImage();
    expect(await f.preview(reference.id)).toEqual({
      type: "image_preview_result",
      id: reference.id,
      preview: `data:image/png;base64,${pixelPng().toString("base64")}`,
    });
    const updated = pixelPng(19, 83, 121);
    await writeFile(f.path, updated);
    expect(await f.preview(reference.id)).toMatchObject({
      preview: `data:image/png;base64,${updated.toString("base64")}`,
    });
    await unlink(f.path);
    expect(await f.preview(reference.id)).toMatchObject({
      error: expect.stringContaining("截图.png：文件已删除"),
    });
    expect(await f.preview("unknown")).toMatchObject({
      error: expect.stringContaining("引用已失效"),
    });
  } finally {
    await f.close();
  }
});
