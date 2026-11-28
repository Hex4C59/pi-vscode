// 图片附件属性：生成 PNG 字节与回执顺序，检查载荷和草稿。
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import fc from "fast-check";
import { expect, test } from "vitest";
import type { SidebarFileReference, SidebarImageReference } from "../../src/contracts/sidebar";
import { createAttachments } from "../../src/host/vscode/attachments";
import {
  createSidebarState,
  sidebarReducer,
  type SidebarState,
} from "../../src/webview/sidebarState";
import { pixelPng } from "../fixtures/imageAttachment";

const scope = "images-a";
const first: SidebarImageReference = { kind: "image", id: "first", name: "截图一.png" };
const second: SidebarImageReference = { kind: "image", id: "second", name: "截图二.jpg" };
const word = fc
  .array(fc.constantFrom("a", "文", "🙂", "é", "\t", "\n", " "))
  .map((parts) => parts.join(""));
const settings = {
  numRuns: 300,
  seed: process.env.FC_SEED === undefined ? undefined : Number(process.env.FC_SEED),
  path: process.env.FC_PATH,
  endOnFailure: process.env.FC_PATH !== undefined,
};

test("IMAGE-P01 图片载荷保留原始字节，文字引用按选择次序组成正文", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pi-image-property-"));
  const root = join(directory, "workspace");
  await mkdir(root);
  const image = join(directory, "截图.png");
  const a = join(root, "a.txt");
  const b = join(root, "b.txt");
  const attachments = createAttachments({
    root,
    findFiles: async () => [a, b],
    owns: (path) => path === a || path === b,
  });
  try {
    await fc.assert(
      fc.asyncProperty(
        fc.tuple(fc.nat(255), fc.nat(255), fc.nat(255)),
        word,
        word,
        word,
        fc.boolean(),
        async ([r, g, bColor], question, aText, bText, reverse) => {
          const bytes = pixelPng(r, g, bColor);
          await Promise.all([writeFile(image, bytes), writeFile(a, aText), writeFile(b, bText)]);
          const chosen = await attachments.addImage(image);
          const [one, two] = await attachments.search("", new AbortController().signal);
          const order = reverse ? [two!, one!] : [one!, two!];
          const ids = [order[0]!.id, chosen.id, order[1]!.id];
          const texts = { "a.txt": aText, "b.txt": bText };
          const blocks = order.map(
            ({ path }) => `"${path}"\n\`\`\`\n${texts[path as keyof typeof texts]}\n\`\`\``,
          );
          const prompt = `问题${question}`;
          expect(await attachments.preparePrompt(prompt, ids)).toEqual({
            text: `${prompt}\n\n引用：\n\n${blocks.join("\n\n")}`,
            images: [{ type: "image", mimeType: "image/png", data: bytes.toString("base64") }],
          });
        },
      ),
      settings,
    );
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
});

test("IMAGE-P03 缩略图只跟随仍在引用里的图片，换图、移除、切换作用域和成功回执后释放", () => {
  fc.assert(
    fc.property(word, fc.constantFrom("replace", "remove", "scope", "accept"), (body, change) => {
      const preview = "data:image/png;base64,AA==";
      let state = createSidebarState(`问题${body}`, scope, [first]);
      state = sidebarReducer(state, { type: "image_preview_result", id: first.id, preview });
      expect(state.imagePreviews).toEqual({ [first.id]: preview });
      if (change === "replace")
        state = sidebarReducer(state, {
          type: "image_added",
          scopeId: scope,
          reference: second,
        });
      if (change === "remove")
        state = sidebarReducer(state, { type: "remove_reference", id: first.id });
      if (change === "scope")
        state = sidebarReducer(state, { type: "reference_scope", scopeId: "images-b" });
      if (change === "accept") {
        state = sidebarReducer(state, { type: "submit", requestId: "sent" });
        state = sidebarReducer(state, {
          type: "prompt_result",
          requestId: "sent",
          accepted: true,
        });
      }
      const imageIds = state.references.filter(({ kind }) => kind === "image").map(({ id }) => id);
      expect(Object.keys(state.imagePreviews).every((id) => imageIds.includes(id))).toBe(true);
      expect(state.imagePreviews[first.id]).toBeUndefined();
      // 迟到的预览结果不能为已经不存在的引用恢复缩略图。
      const late = sidebarReducer(state, {
        type: "image_preview_result",
        id: first.id,
        preview,
      });
      expect(late.imagePreviews[first.id]).toBeUndefined();
    }),
    settings,
  );
});

test("IMAGE-P02 当前宿主签发的图片才可替换，匹配且未编辑的成功回执才清理", () => {
  fc.assert(
    fc.property(
      word,
      fc.integer({ min: 0, max: 4 }),
      fc.constantFrom("none", "replace", "remove", "edit", "scope"),
      fc.boolean(),
      fc.boolean(),
      (body, count, change, matching, accepted) => {
        const text = `问题${body}`;
        const files: SidebarFileReference[] = Array.from({ length: count }, (_, i) => ({
          kind: "file",
          id: `file-${i}`,
          path: `文件${i}.txt`,
        }));
        const initial = createSidebarState(text, scope, files);
        const add = (state: SidebarState, reference: SidebarImageReference, scopeId = scope) =>
          sidebarReducer(state, { type: "image_added", scopeId, reference });
        expect(add(initial, first, "other")).toBe(initial);
        const added = add(initial, first);
        if (count === 4) {
          expect(added.promptError, "超过共享额度时应提示原因").toContain("4 项");
          expect(added.references).toEqual(files);
          return;
        }
        expect(added.references, "应该保留图片标签").toEqual([...files, first]);
        const replaced = add(added, second);
        expect(replaced.references).toEqual([...files, second]);
        let state = sidebarReducer(replaced, { type: "submit", requestId: "sent" });
        if (change === "replace") state = add(state, first);
        if (change === "remove")
          state = sidebarReducer(state, { type: "remove_reference", id: second.id });
        if (change === "edit") state = sidebarReducer(state, { type: "edit", text: `${text}改` });
        if (change === "scope") {
          state = sidebarReducer(state, { type: "reference_scope", scopeId: "images-b" });
          expect(add(state, first)).toBe(state);
        }
        const reply = sidebarReducer(state, {
          type: "prompt_result",
          requestId: matching ? "sent" : "earlier",
          accepted,
          ...(accepted ? {} : { error: "图片不可读" }),
        });
        if (matching && accepted && change === "none")
          expect(reply).toMatchObject({ references: [], draft: "" });
        else expect(reply).toMatchObject({ references: state.references, draft: state.draft });
      },
    ),
    settings,
  );
});
