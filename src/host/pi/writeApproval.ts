// Pi 审批扩展：用内置 edit 和 write 计算写入内容，确认后逐次写入。
import { constants } from "node:fs";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import {
  createEditToolDefinition,
  createWriteToolDefinition,
  type ExtensionAPI,
  type ExtensionToolContext,
} from "@earendil-works/pi-coding-agent";
import type { AgentWritePreview } from "../../session/agentPort";
import { writeApprovalStatusKey, writeApprovalTitle } from "./writeApprovalProtocol";

/** 原文在确认期间改变，需要让 Pi 重新计算写入内容。 */
class PreviewChanged extends Error {}

async function readOriginal(path: string): Promise<Buffer | null> {
  try {
    return await readFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function retryChanged<T>(attempt: (refreshed: boolean) => Promise<T>): Promise<T> {
  for (let refreshed = false; ; refreshed = true) {
    try {
      return await attempt(refreshed);
    } catch (error) {
      if (!(error instanceof PreviewChanged)) throw error;
    }
  }
}

async function approveAndWrite(
  ctx: ExtensionToolContext,
  signal: AbortSignal | undefined,
  change: Omit<AgentWritePreview, "before">,
  before: Buffer | null,
) {
  const preview: AgentWritePreview = { ...change, before: before?.toString("utf8") ?? null };
  const approved = await ctx.ui.confirm(writeApprovalTitle, JSON.stringify(preview), { signal });
  signal?.throwIfAborted();
  if (!approved) throw new Error(`用户拒绝了 ${change.tool} 写入 ${change.path}。`);

  const current = await readOriginal(change.path);
  if (before === null ? current !== null : current === null || !before.equals(current)) {
    throw new PreviewChanged();
  }
  signal?.throwIfAborted();
  if (change.tool === "write" && before === null)
    await mkdir(dirname(change.path), { recursive: true });
  signal?.throwIfAborted();
  await writeFile(change.path, change.after, "utf8");
}

/** 每个 RPC 会话保留当前启用的工具，只为 Pi 的内置文件工具接入审批。 */
export default function (pi: ExtensionAPI) {
  pi.on("session_start", (_event, ctx) => {
    if (ctx.mode !== "rpc") return;
    const builtins = pi.getAllTools().filter((tool) => tool.sourceInfo.source === "builtin");
    if (builtins.some(({ name }) => name === "edit")) {
      pi.registerTool({
        ...createEditToolDefinition(ctx.cwd),
        defaultActive: false,
        execute(callId, input, signal, onUpdate, toolCtx) {
          return retryChanged((refreshed) => {
            let original: Buffer | null = null;
            const edit = createEditToolDefinition(toolCtx.cwd, {
              operations: {
                access: (path) => access(path, constants.R_OK | constants.W_OK),
                readFile: async (path) => (original = await readFile(path)),
                writeFile: (path, after) =>
                  approveAndWrite(
                    toolCtx,
                    signal,
                    { callId, path, after, refreshed, tool: "edit" },
                    original,
                  ),
              },
            });
            return edit.execute(callId, input, signal, onUpdate, toolCtx);
          });
        },
      });
    }
    if (builtins.some(({ name }) => name === "write")) {
      pi.registerTool({
        ...createWriteToolDefinition(ctx.cwd),
        defaultActive: false,
        execute(callId, input, signal, onUpdate, toolCtx) {
          return retryChanged((refreshed) => {
            const write = createWriteToolDefinition(toolCtx.cwd, {
              operations: {
                // 新文件获准前不创建父目录。
                mkdir: () => Promise.resolve(),
                writeFile: async (path, after) =>
                  approveAndWrite(
                    toolCtx,
                    signal,
                    { callId, path, after, refreshed, tool: "write" },
                    await readOriginal(path),
                  ),
              },
            });
            return write.execute(callId, input, signal, onUpdate, toolCtx);
          });
        },
      });
    }
    ctx.ui.setStatus(writeApprovalStatusKey, "ready");
  });
}
