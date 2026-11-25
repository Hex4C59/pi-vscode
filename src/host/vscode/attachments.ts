// 引用：校验 Pi 工作区里的文件和选区，按提交顺序提供正文。
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { open, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import {
  maxReferences,
  referenceLabel,
  type SidebarFileReference,
  type SidebarSelectionReference,
} from "../../contracts/sidebar";
import { fencedText } from "./fencedText";
import type { SelectionLocation, SelectionSnapshot } from "./selection";

const candidateLimit = 20;
const referenceSizeLimit = 32 * 1024;

type ReferenceOptions = {
  root: string;
  findFiles(signal: AbortSignal): Promise<string[]>;
  owns(path: string): boolean;
};

type StoredReference =
  { kind: "file"; file: string; path: string } | (SidebarSelectionReference & SelectionSnapshot);

export interface Attachments {
  scopeId: string;
  search(query: string, signal: AbortSignal): Promise<SidebarFileReference[]>;
  addSelection(snapshot: SelectionSnapshot): Promise<SidebarSelectionReference>;
  locateSelection(id: string): Promise<SelectionLocation>;
  preparePrompt(text: string, referenceIds: string[]): Promise<string>;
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
  return `${question}\n\n引用：\n\n${blocks.join("\n\n")}`;
}

async function readText(path: string) {
  // 文件可能在校验后被换掉，打开时不跟随新链接，也不等待管道写入。
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!(await handle.stat()).isFile()) throw new Error("不是普通文件");
    const bytes = Buffer.alloc(referenceSizeLimit + 1);
    let length = 0;
    while (length < bytes.length) {
      const { bytesRead } = await handle.read(bytes, length, bytes.length - length, length);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length > referenceSizeLimit) throw new Error("文件超过 32 KiB");
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
        bytes.subarray(0, length),
      );
    } catch {
      throw new Error("文件不是有效的 UTF-8 文本");
    }
    if (text.includes("\0")) throw new Error("文件不是文本");
    return text;
  } finally {
    await handle.close();
  }
}

function readError(path: string, error: NodeJS.ErrnoException) {
  const reason =
    error.code === "ENOENT"
      ? "文件已删除"
      : error.code === "EISDIR"
        ? "不是普通文件"
        : error.code
          ? "无法读取文件"
          : error.message;
  return new Error(`${path}：${reason}。`);
}

/** 引用随宿主保留，页面重开后可以沿用。 */
export function createAttachments({ root, findFiles, owns }: ReferenceOptions): Attachments {
  const byPath = new Map<string, SidebarFileReference>();
  const byId = new Map<string, StoredReference>();
  const rootOnDisk = () =>
    realpath(root).catch(() => {
      throw new Error("Pi 工作区文件夹不可用。");
    });
  const ownsTarget = (realRoot: string, target: string) => {
    const path = childPath(realRoot, target);
    return path !== undefined && owns(join(root, path));
  };
  const checkTarget = async (file: string, realRoot: string) => {
    const target = await realpath(file);
    if (!owns(file) || !ownsTarget(realRoot, target)) {
      throw new Error("目标不在 Pi 使用的工作区内");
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
      if (!path || !owns(file)) throw new Error("请在 Pi 使用的工作区文件夹中选中一段代码。");
      if (Buffer.byteLength(text) > referenceSizeLimit)
        throw new Error(`${path}：选区超过 32 KiB。`);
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
    /** 仅允许打开已签发且仍属于当前工作区的选区位置。 */
    async locateSelection(id) {
      const reference = byId.get(id);
      if (reference?.kind !== "selection") throw new Error("选区引用已失效，请重新添加。");
      const { file, path, start, end } = reference;
      await checkSelectionPath(file, path);
      return { file, start, end };
    },
    /** 任一引用失效时结束整个提问，用户可以修正后重试。 */
    async preparePrompt(text, referenceIds) {
      if (!referenceIds.length) return text;
      if (referenceIds.length > maxReferences) {
        throw new Error(`一次最多添加 ${maxReferences} 项引用。`);
      }
      if (!text.trim()) throw new Error("请先输入问题。");
      if (text.startsWith("/")) throw new Error("请先移除引用，再运行 Pi 命令。");
      const references = [...new Set(referenceIds)].map((id) => {
        const reference = byId.get(id);
        if (!reference) throw new Error("引用已失效，请重新选择。");
        return reference;
      });
      let realRoot: Promise<string> | undefined;
      const blocks = await Promise.all(
        references.map(async (reference) => {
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
      );
      return formatReferencePrompt(text, blocks);
    },
  };
}
