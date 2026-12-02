// 附件：校验工作区引用、图片文件和剪贴板截图，为提交准备正文和图片。
import { t } from "../../shared/i18n";
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { open, realpath, stat } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  type SidebarDiagnosticReference,
  type SidebarFileReference,
  type SidebarImageReference,
  type SidebarSelectionReference,
} from "../../contracts/sidebar";
import { maxImageBytes, maxReferences, referenceLabel } from "../../shared/reference";
import type { AgentImage, PreparedPrompt } from "../../session/agentPort";
import type { DiagnosticSnapshot } from "./diagnostics";
import { fencedText } from "./fencedText";
import type { SelectionLocation, SelectionSnapshot } from "./selection";

const candidateLimit = 20;
const referenceSizeLimit = 32 * 1024;
const imageSizeError = "图片超过 5 MiB";
const pngHeader = Buffer.from("89504e470d0a1a0a", "hex");

type ReferenceOptions = {
  root: string;
  findFiles(signal: AbortSignal): Promise<string[]>;
  owns(path: string): boolean;
};

type PastedImage = SidebarImageReference & { content: AgentImage };
type StoredImage = (SidebarImageReference & { file: string }) | PastedImage;

type StoredReference =
  | { kind: "file"; file: string; path: string }
  | (SidebarSelectionReference & SelectionSnapshot)
  | SidebarDiagnosticReference
  | StoredImage;

export interface Attachments {
  scopeId: string;
  search(query: string, signal: AbortSignal): Promise<SidebarFileReference[]>;
  addSelection(snapshot: SelectionSnapshot): Promise<SidebarSelectionReference>;
  diagnosticPath(file: string): Promise<string>;
  addDiagnostic(snapshot: DiagnosticSnapshot): Promise<SidebarDiagnosticReference>;
  addImage(file: string): Promise<SidebarImageReference>;
  addPastedImage(bytes: ArrayBuffer, retainedImageId?: string): SidebarImageReference;
  imagePreview(id: string): Promise<string>;
  resolveFileLink(link: string): Promise<{ file: string; line?: number }>;
  locateSelection(id: string): Promise<SelectionLocation>;
  preparePrompt(text: string, referenceIds: string[]): Promise<PreparedPrompt>;
}

function childPath(root: string, file: string) {
  const path = relative(root, file);
  if (path && !isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`)) return path;
}

/** 让每项引用的标签与完整正文可区分。 */
export function formatReferencePrompt(
  question: string,
  references: Array<{ label: string; text: string }>,
) {
  if (!references.length) return question;
  const blocks = references.map(
    ({ label, text }) => `${JSON.stringify(label)}\n${fencedText(text)}`,
  );
  return t("{0}\n\n引用：\n\n{1}", question, blocks.join("\n\n"));
}

async function readBytes(path: string, limit: number, limitError: string) {
  // 文件可能在校验后被换掉，打开时不跟随新链接，也不等待管道写入。
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw new Error(t("不是普通文件"));
    if (info.size > limit) throw new Error(limitError);
    const bytes = Buffer.alloc(limit + 1);
    let length = 0;
    while (length < bytes.length) {
      const { bytesRead } = await handle.read(bytes, length, bytes.length - length, length);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length > limit) throw new Error(limitError);
    return bytes.subarray(0, length);
  } finally {
    await handle.close();
  }
}

async function readText(path: string) {
  const bytes = await readBytes(path, referenceSizeLimit, t("文件超过 32 KiB"));
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Error(t("文件不是有效的 UTF-8 文本"));
  }
  if (text.includes("\0")) throw new Error(t("文件不是文本"));
  return text;
}

function imageContent(bytes: Buffer): AgentImage {
  let mimeType: AgentImage["mimeType"];
  if (bytes.subarray(0, pngHeader.length).equals(pngHeader)) mimeType = "image/png";
  else if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) mimeType = "image/jpeg";
  else throw new Error(t("请使用 PNG 或 JPEG 图片"));
  return { type: "image", mimeType, data: bytes.toString("base64") };
}

function imageDataUrl(image: AgentImage) {
  return `data:${image.mimeType};base64,${image.data}`;
}

async function readImage(image: StoredImage): Promise<AgentImage> {
  if ("content" in image) return image.content;
  const { file, name } = image;
  try {
    return imageContent(await readBytes(file, maxImageBytes, t(imageSizeError)));
  } catch (error) {
    throw readError(name, error as NodeJS.ErrnoException);
  }
}

function readError(path: string, error: NodeJS.ErrnoException) {
  const reason =
    error.code === "ENOENT"
      ? t("文件已删除")
      : error.code === "EISDIR"
        ? t("不是普通文件")
        : error.code
          ? t("无法读取文件")
          : error.message;
  return new Error(`${path}：${reason}。`);
}

/** 引用随宿主保留，页面重开后可以沿用。 */
export function createAttachments({ root, findFiles, owns }: ReferenceOptions): Attachments {
  const byPath = new Map<string, SidebarFileReference>();
  const byId = new Map<string, StoredReference>();
  const pastedImages = new Map<string, PastedImage>();
  const rootOnDisk = () =>
    realpath(root).catch(() => {
      throw new Error(t("Pi 工作区文件夹不可用。"));
    });
  const ownsTarget = (realRoot: string, target: string) => {
    const path = childPath(realRoot, target);
    return path !== undefined && owns(join(root, path));
  };
  const checkTarget = async (file: string, realRoot: string) => {
    const target = await realpath(file);
    if (!owns(file) || !ownsTarget(realRoot, target)) {
      throw new Error(t("目标不在 Pi 使用的工作区内"));
    }
    return target;
  };
  const checkSelectionPath = async (file: string, path: string) => {
    try {
      await checkTarget(file, await rootOnDisk());
    } catch (error) {
      throw readError(path, error as NodeJS.ErrnoException);
    }
  };
  const diagnosticPath = async (file: string) => {
    const path = childPath(root, file)?.split(sep).join("/");
    if (!path || !owns(file)) throw new Error(t("请在 Pi 使用的工作区文件夹中选择诊断。"));
    await checkSelectionPath(file, path);
    return path;
  };
  const issueFile = (file: string, path: string) => {
    const previous = byPath.get(file);
    if (previous) return previous;
    const reference = { kind: "file", id: randomUUID(), path } as const;
    byPath.set(file, reference);
    byId.set(reference.id, { kind: "file", file, path });
    return reference;
  };

  return {
    scopeId: randomUUID(),
    async resolveFileLink(link) {
      const path = decodeURIComponent(link);
      const suffix = /:(\d+)$/.exec(path);
      const filename = suffix ? path.slice(0, suffix.index) : path;
      if (
        !filename ||
        /^[/\\]{2}/.test(filename) ||
        (/^[a-z][a-z\d+.-]*:/i.test(filename) && !/^[a-z]:[/\\]/i.test(filename)) ||
        filename.includes("\0")
      )
        throw new Error(t("请选择当前工作区内的文件。"));
      const file = resolve(root, filename);
      if (!childPath(root, file) || !owns(file)) throw new Error(t("目标不在 Pi 使用的工作区内。"));
      const target = await checkTarget(file, await rootOnDisk());
      if (!(await stat(target)).isFile()) throw new Error(t("链接目标不是普通文件。"));
      return { file: target, ...(suffix ? { line: Number(suffix[1]) } : {}) };
    },
    /** 先筛选并排序路径，只为这次交付的候选签发标识。 */
    async search(query, signal) {
      signal.throwIfAborted();
      const [realRoot, files] = await Promise.all([rootOnDisk(), findFiles(signal)]);
      const needle = query.toLowerCase();
      const matches = [];
      for (const file of new Set(files)) {
        const path = childPath(root, file)?.split(sep).join("/");
        if (path?.toLowerCase().includes(needle) && owns(file)) matches.push({ file, path });
      }
      matches.sort((a, b) => a.path.localeCompare(b.path));
      const candidates: SidebarFileReference[] = [];
      for (const { file, path } of matches) {
        signal.throwIfAborted();
        const target = await realpath(file).catch(() => undefined);
        if (!target || !ownsTarget(realRoot, target)) continue;
        const info = await stat(target).catch(() => undefined);
        if (info?.isFile()) candidates.push(issueFile(file, path));
        if (candidates.length === candidateLimit) break;
      }
      signal.throwIfAborted();
      return candidates;
    },
    /** 保存捕获时的文本，页面只拿到标签需要的字段。 */
    async addSelection(snapshot) {
      const { file, start, end, text } = snapshot;
      const path = childPath(root, file)?.split(sep).join("/");
      if (!path || !owns(file)) throw new Error(t("请在 Pi 使用的工作区文件夹中选中一段代码。"));
      if (Buffer.byteLength(text) > referenceSizeLimit)
        throw new Error(t("{0}：选区超过 32 KiB。", path));
      await checkSelectionPath(file, path);
      const reference: SidebarSelectionReference = {
        kind: "selection",
        id: randomUUID(),
        path,
        startLine: start.line + 1,
        endLine: end.line > start.line && end.character === 0 ? end.line : end.line + 1,
      };
      byId.set(reference.id, { ...reference, ...snapshot });
      return reference;
    },
    diagnosticPath,
    /** 每次添加独立记录编辑器快照，包括同一位置的不同等级。 */
    async addDiagnostic({ file, ...snapshot }) {
      const path = await diagnosticPath(file);
      if (
        Buffer.byteLength(snapshot.message) + Buffer.byteLength(snapshot.codeText) >
        referenceSizeLimit
      )
        throw new Error(t("{0}：诊断消息与代码合计超过 32 KiB。", path));
      const reference: SidebarDiagnosticReference = {
        kind: "diagnostic",
        id: randomUUID(),
        path,
        ...snapshot,
      };
      byId.set(reference.id, reference);
      return reference;
    },
    /** 记录用户选择的文件，只把名称和标识交给页面。 */
    async addImage(file) {
      const reference: SidebarImageReference = {
        kind: "image",
        id: randomUUID(),
        name: basename(file),
      };
      try {
        byId.set(reference.id, { ...reference, file: await realpath(file) });
      } catch (error) {
        throw readError(reference.name, error as NodeJS.ErrnoException);
      }
      return reference;
    },
    /** 页面还可能用原截图，保留它和本次签发的截图供重开侧栏使用。 */
    addPastedImage(bytes, retainedImageId) {
      if (bytes.byteLength > maxImageBytes) throw new Error(t("图片超过 5 MiB。"));
      const content = imageContent(Buffer.from(bytes));
      const reference: SidebarImageReference = {
        kind: "image",
        id: randomUUID(),
        name: t("剪贴板截图"),
      };
      for (const id of pastedImages.keys()) {
        if (id !== retainedImageId) pastedImages.delete(id);
      }
      pastedImages.set(reference.id, { ...reference, content });
      return reference;
    },
    /** 按签发标识取回预览；文件图片读当前磁盘内容，剪贴板图片用保存的快照。 */
    async imagePreview(id) {
      const pasted = pastedImages.get(id);
      if (pasted) return imageDataUrl(pasted.content);
      const reference = byId.get(id);
      if (reference?.kind !== "image") throw new Error(t("图片引用已失效，请重新添加。"));
      return imageDataUrl(await readImage(reference));
    },
    /** 仅允许打开已签发且仍属于当前工作区的选区位置。 */
    async locateSelection(id) {
      const reference = byId.get(id);
      if (reference?.kind !== "selection") throw new Error(t("选区引用已失效，请重新添加。"));
      const { file, path, start, end } = reference;
      await checkSelectionPath(file, path);
      return { file, start, end };
    },
    /** 任一引用失效时结束整个提问，用户可以修正后重试。 */
    async preparePrompt(text, referenceIds) {
      if (!referenceIds.length) return { text };
      if (referenceIds.length > maxReferences) {
        throw new Error(t("一次最多添加 {0} 项引用。", maxReferences));
      }
      if (!text.trim()) throw new Error(t("请先输入问题。"));
      if (text.startsWith("/")) throw new Error(t("请先移除引用，再运行 Pi 命令。"));
      const references = [...new Set(referenceIds)].map((id) => {
        const reference = byId.get(id) ?? pastedImages.get(id);
        if (!reference) throw new Error(t("引用已失效，请重新选择。"));
        return reference;
      });
      const selectedImages = references.filter((reference) => reference.kind === "image");
      if (selectedImages.length > 1) throw new Error(t("一次只能发送一张图片。"));
      let realRoot: Promise<string> | undefined;
      const [blocks, images] = await Promise.all([
        Promise.all(
          references
            .filter((reference) => reference.kind !== "image")
            .map(async (reference) => {
              if (reference.kind === "diagnostic") {
                const { path, startLine, endLine, severity, message, codeText } = reference;
                const lines = startLine === endLine ? startLine : `${startLine}-${endLine}`;
                return {
                  label: `${path}:${lines} · ${severity}`,
                  text: `${message}\n\n${codeText}`,
                };
              }
              if (reference.kind === "selection") {
                return { label: referenceLabel(reference), text: reference.text };
              }
              const { file, path } = reference;
              try {
                const target = await checkTarget(file, await (realRoot ??= rootOnDisk()));
                return { label: path, text: await readText(target) };
              } catch (error) {
                throw readError(path, error as NodeJS.ErrnoException);
              }
            }),
        ),
        Promise.all(selectedImages.map(readImage)),
      ]);
      return { text: formatReferencePrompt(text, blocks), ...(images.length ? { images } : {}) };
    },
  };
}
