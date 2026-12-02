// 测试用 Pi 插件：产生工具审批和可在编辑器预览的写入请求。
import { setLanguage, t } from "../../src/shared/i18n";
import { constants } from "node:fs";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import {
  createEditToolDefinition,
  createWriteToolDefinition,
  type ExtensionAPI,
  type ExtensionToolContext,
  type SourceInfo,
} from "@earendil-works/pi-coding-agent";
import type { AgentToolApproval, AgentWritePreview } from "../../src/session/agentPort";
import { toolApprovalTitle } from "../../src/host/pi/toolPermissionsProtocol";
import { writeApprovalTitle } from "../../src/host/pi/writeApprovalProtocol";
const permissionModeEnv = "PI_VSCODE_PERMISSION_MODE";
const toolPermissionsStatusKey = "pi-vscode.tool-permissions.mode";
const isPermissionMode = (mode: string) => ["confirm", "read_only", "auto"].includes(mode);

const readTools = new Set(["read", "grep", "find", "ls"]);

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
  if (!approved) throw new Error(t("用户拒绝了 {0} 写入 {1}。", change.tool, change.path));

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

/** 每条 RPC 连接固定权限模式，文件工具在实际写入处确认。 */
export default function (pi: ExtensionAPI) {
  setLanguage(process.env.PI_VSCODE_LANGUAGE);
  const mode = process.env[permissionModeEnv] ?? "confirm";
  if (!isPermissionMode(mode)) throw new Error(t("无效的工具权限模式：{0}。", mode));
  const fileToolSources = new Map<string, SourceInfo>();

  pi.on("tool_call", async (event, ctx) => {
    if (ctx.mode !== "rpc") return;
    const source = pi.getAllTools().find(({ name }) => name === event.toolName)?.sourceInfo;
    if (ctx.signal?.aborted)
      return { block: true, reason: t("已取消执行工具 {0}。", event.toolName) };
    if (mode === "auto") return;
    if (source?.source === "builtin" && readTools.has(event.toolName)) return;
    if (mode === "read_only") {
      return {
        block: true,
        reason: t("只读工具模式阻止 {0}，仅允许 Pi 内置 read、grep、find、ls。", event.toolName),
      };
    }

    const ownSource = fileToolSources.get(event.toolName);
    if (
      ownSource &&
      source?.path === ownSource.path &&
      source.source === ownSource.source &&
      source.scope === ownSource.scope &&
      source.origin === ownSource.origin
    ) {
      return;
    }
    const approval: AgentToolApproval = {
      callId: event.toolCallId,
      tool: event.toolName,
      input: JSON.stringify(event.input, null, 2),
    };
    const approved = await ctx.ui.confirm(toolApprovalTitle, JSON.stringify(approval), {
      signal: ctx.signal,
    });
    if (ctx.signal?.aborted)
      return { block: true, reason: t("已取消执行工具 {0}。", event.toolName) };
    if (!approved) return { block: true, reason: t("用户拒绝执行工具 {0}。", event.toolName) };
  });

  pi.on("session_start", (_event, ctx) => {
    if (ctx.mode !== "rpc") return;
    if (mode !== "confirm") {
      ctx.ui.setStatus(toolPermissionsStatusKey, mode);
      return;
    }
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
    // 注册后来源属于本扩展；保存来源才能识别后续的第三方同名覆盖。
    const tools = pi.getAllTools();
    for (const { name } of builtins) {
      if (name === "edit" || name === "write") {
        fileToolSources.set(name, { ...tools.find((tool) => tool.name === name)!.sourceInfo });
      }
    }
    ctx.ui.setStatus(toolPermissionsStatusKey, mode);
  });
}
