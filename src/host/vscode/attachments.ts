// 文件引用：按 Pi 工作区签发标识，在提问时读出仍有效的磁盘文本。
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { open, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { maxFileReferences, type SidebarFileReference } from "../../contracts/sidebar";
import { fencedText } from "./fencedText";

const candidateLimit = 20;
const fileSizeLimit = 32 * 1024;

type ReferenceOptions = {
  root: string;
  findFiles(signal: AbortSignal): Promise<string[]>;
  owns(path: string): boolean;
};

export interface FileReferences {
  scopeId: string;
  search(query: string, signal: AbortSignal): Promise<SidebarFileReference[]>;
  preparePrompt(text: string, fileIds: string[]): Promise<string>;
}

function childPath(root: string, file: string) {
  const path = relative(root, file);
  if (path && !isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`)) return path;
}

/** 让文件路径和正文保持可区分，正文不参与提问或路径的拼接规则。 */
export function formatFilePrompt(question: string, files: Array<{ path: string; text: string }>) {
  if (!files.length) return question;
  const references = files.map(({ path, text }) => `${JSON.stringify(path)}\n${fencedText(text)}`);
  return `${question}\n\n文件引用：\n\n${references.join("\n\n")}`;
}

async function readText(path: string) {
  // 文件可能在校验后被换掉，打开时不跟随新链接，也不等待管道写入。
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!(await handle.stat()).isFile()) throw new Error("不是普通文件");
    const bytes = Buffer.alloc(fileSizeLimit + 1);
    let length = 0;
    while (length < bytes.length) {
      const { bytesRead } = await handle.read(bytes, length, bytes.length - length, length);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length > fileSizeLimit) throw new Error("文件超过 32 KiB");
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

/** 文件表随宿主保留，页面重开后可以沿用同一份引用。 */
export function createFileReferences({ root, findFiles, owns }: ReferenceOptions): FileReferences {
  const byPath = new Map<string, SidebarFileReference>();
  const byId = new Map<string, { file: string; path: string }>();
  const rootOnDisk = () =>
    realpath(root).catch(() => {
      throw new Error("Pi 工作区文件夹不可用。");
    });
  const ownsTarget = (realRoot: string, target: string) => {
    const path = childPath(realRoot, target);
    return path !== undefined && owns(join(root, path));
  };
  const issue = (file: string, path: string) => {
    const previous = byPath.get(file);
    if (previous) return previous;
    const reference = { id: randomUUID(), path };
    byPath.set(file, reference);
    byId.set(reference.id, { file, path });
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
        if (info?.isFile()) candidates.push(issue(file, path));
        if (candidates.length === candidateLimit) break;
      }
      signal.throwIfAborted();
      return candidates;
    },
    /** 任一引用失效时结束整个提问，用户可以修正后重试。 */
    async preparePrompt(text, fileIds) {
      if (!fileIds.length) return text;
      if (fileIds.length > maxFileReferences) {
        throw new Error(`一次最多引用 ${maxFileReferences} 个文件。`);
      }
      if (!text.trim()) throw new Error("请先输入问题。");
      if (text.startsWith("/")) throw new Error("请先移除引用，再运行 Pi 命令。");
      const references = [...new Set(fileIds)].map((id) => {
        const reference = byId.get(id);
        if (!reference) throw new Error("文件引用已失效，请重新选择。");
        return reference;
      });
      const realRoot = await rootOnDisk();
      const files = await Promise.all(
        references.map(async ({ file, path }) => {
          try {
            const target = await realpath(file);
            if (!owns(file) || !ownsTarget(realRoot, target)) {
              throw new Error("目标不在 Pi 工作区内");
            }
            return { path, text: await readText(target) };
          } catch (error) {
            throw readError(path, error as NodeJS.ErrnoException);
          }
        }),
      );
      return formatFilePrompt(text, files);
    },
  };
}
