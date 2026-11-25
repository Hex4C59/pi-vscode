// 粘贴截图属性：核对宿主快照字节和不同顺序下的草稿回执。
import { tmpdir } from "node:os";
import fc from "fast-check";
import { expect, test } from "vitest";
import type { SidebarFileReference, SidebarImageReference } from "../../src/contracts/sidebar";
import { createAttachments } from "../../src/host/vscode/attachments";
import { createSidebarState, sidebarReducer } from "../../src/webview/sidebarState";
import { pixelPng } from "../fixtures/imageAttachment";

const scopeId = "workspace-a";
const selected: SidebarImageReference = { kind: "image", id: "selected", name: "图.png" };
const pasted: SidebarImageReference = { kind: "image", id: "pasted", name: "剪贴板截图" };
const config = {
  numRuns: 300,
  seed: process.env.FC_SEED === undefined ? undefined : Number(process.env.FC_SEED),
  path: process.env.FC_PATH,
  endOnFailure: process.env.FC_PATH !== undefined,
};

test("PASTE-P01 剪贴板字节快照随问题原样发送", async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.tuple(fc.nat(255), fc.nat(255), fc.nat(255)),
      fc.string(),
      async (colors, text) => {
        const attachments = createAttachments({
          root: tmpdir(),
          findFiles: async () => [],
          owns: () => false,
        });
        const original = pixelPng(...colors);
        const bytes = Uint8Array.from(original);
        const reference = attachments.addPastedImage(bytes.buffer);
        bytes.reverse();
        const question = `截图 ${text}`;
        expect(await attachments.preparePrompt(question, [reference.id])).toEqual({
          text: question,
          images: [{ type: "image", mimeType: "image/png", data: original.toString("base64") }],
        });
      },
    ),
    config,
  );
});

test("PASTE-P02 粘贴与旧提问回执交错，当前宿主与请求决定是否换图", () => {
  fc.assert(
    fc.property(
      fc.string(),
      fc.integer({ min: 0, max: 4 }),
      fc.boolean(),
      fc.boolean(),
      fc.boolean(),
      fc.boolean(),
      (suffix, count, hasImage, promptFirst, scopeChanges, pasteSucceeds) => {
        const text = `问题 ${suffix}`;
        const files: SidebarFileReference[] = Array.from({ length: count }, (_, index) => ({
          kind: "file",
          id: `file-${index}`,
          path: `文件${index}.txt`,
        }));
        const references = hasImage && count < 4 ? [selected, ...files] : files;
        let state = createSidebarState(text, scopeId, references);
        state = sidebarReducer(state, { type: "submit", requestId: "old-prompt" });
        const before = state.draftVersion;
        state = sidebarReducer(state, { type: "paste_image_start", requestId: "paste", scopeId });
        expect(state.draftVersion, "开始读取图片应保护草稿").toBeGreaterThan(before);
        expect(state.pendingPastedImage).toEqual({ requestId: "paste", scopeId });
        expect(sidebarReducer(state, { type: "submit", requestId: "too-soon" })).toBe(state);
        const success = {
          type: "paste_image_result",
          requestId: "paste",
          scopeId,
          ok: true,
          reference: pasted,
        } as const;
        const error = {
          type: "paste_image_result",
          requestId: "paste",
          scopeId,
          ok: false,
          error: "格式无效",
        } as const;
        const receipt = { type: "prompt_result", requestId: "old-prompt", accepted: true } as const;
        expect(sidebarReducer(state, { ...success, requestId: "earlier-paste" })).toBe(state);
        expect(sidebarReducer(state, { ...success, scopeId: "workspace-b" })).toBe(state);
        if (scopeChanges)
          state = sidebarReducer(state, { type: "reference_scope", scopeId: "workspace-b" });
        if (promptFirst) state = sidebarReducer(state, receipt);
        state = sidebarReducer(state, pasteSucceeds ? success : error);
        if (!promptFirst) state = sidebarReducer(state, receipt);
        expect(state.draft).toBe(text);
        expect(state.pendingPastedImage).toBeUndefined();
        if (scopeChanges) expect(state.references).toEqual([]);
        else if (!pasteSucceeds || count === 4) {
          expect(state.references).toEqual(references);
          expect(state.promptError).toContain(pasteSucceeds ? "4 项" : "格式无效");
        } else
          expect(state.references).toEqual(
            references[0] === selected ? [pasted, ...files] : [...files, pasted],
          );
      },
    ),
    config,
  );
});
