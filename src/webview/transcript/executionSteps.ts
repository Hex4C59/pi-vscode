// 执行记录：按连续调用归组，从命令或文件路径生成可阅读的步骤标题。
import { t, type MessageKey } from "../../shared/i18n";
import type { SidebarEntry } from "../../contracts/sidebar";

export type ToolStep = Extract<SidebarEntry, { kind: "tool" }>;
type TextEntry = Exclude<SidebarEntry, ToolStep>;
export type TranscriptBlock = TextEntry | { id: number; kind: "execution"; steps: ToolStep[] };

/** 仅相邻工具属于同组，文字、通知和错误都保留原来的位置。 */
export function transcriptBlocks(entries: SidebarEntry[]): TranscriptBlock[] {
  const blocks: TranscriptBlock[] = [];
  for (const entry of entries) {
    const last = blocks.at(-1);
    if (entry.kind !== "tool") blocks.push(entry);
    else if (last?.kind === "execution") last.steps.push(entry);
    else blocks.push({ kind: "execution", id: entry.id, steps: [entry] });
  }
  return blocks;
}

type Reply = Extract<SidebarEntry, { kind: "assistant" }>;

/** 用户消息划分轮次；工具调用也可能消耗 token 而没有助手正文。 */
export function turnFooters(entries: SidebarEntry[], settled: boolean) {
  const footers = new Map<number, Reply>();
  let messages: Reply[] = [];
  let lastVisible: number | undefined;
  const finish = () => {
    const last = messages.at(-1);
    if (last && lastVisible !== undefined) {
      footers.set(lastVisible, {
        ...last,
        text: messages
          .map((message) => message.text)
          .filter(Boolean)
          .join("\n\n"),
        model: messages.reduce<string | undefined>(
          (model, message) => message.model ?? model,
          undefined,
        ),
        timestamp: messages.reduce<number | undefined>(
          (stamp, message) => message.timestamp ?? stamp,
          undefined,
        ),
        totalTokens: messages.reduce((sum, message) => sum + (message.totalTokens ?? 0), 0),
      });
    }
    messages = [];
    lastVisible = undefined;
  };
  for (const entry of entries) {
    if (entry.kind === "user") finish();
    else if (entry.kind === "assistant") {
      messages.push(entry);
      if (entry.text) lastVisible = entry.id;
    } else if (entry.kind === "tool") lastVisible = entry.id;
  }
  if (settled) finish();
  return footers;
}

const actions: Record<string, { verb: MessageKey; field: string }> = {
  bash: {
    verb: "运行命令",
    field: "command",
  },
  sandbox_exec: {
    verb: "运行命令",
    field: "command",
  },
  edit: {
    verb: "修改文件",
    field: "path",
  },
  write: {
    verb: "写入文件",
    field: "path",
  },
  read: {
    verb: "读取文件",
    field: "path",
  },
  grep: {
    verb: "搜索内容",
    field: "pattern",
  },
  find: {
    verb: "查找文件",
    field: "pattern",
  },
  ls: {
    verb: "列出目录",
    field: "path",
  },
};

/** 记录的输入可能被截断。无法提取目标时仍可在详情查看原始预览。 */
export function stepTitle(step: ToolStep) {
  const action = Object.hasOwn(actions, step.name) ? actions[step.name] : undefined;
  if (!action) return step.name;
  let target = "";
  try {
    const args: unknown = JSON.parse(step.input);
    if (args && typeof args === "object") {
      const value = (args as Record<string, unknown>)[action.field];
      if (typeof value === "string") target = value.trim().split(/\r?\n/, 1)[0];
    }
  } catch {
    /* 原始输入可以是纯文本或带截断提示的 JSON。 */
  }
  return target ? `${t(action.verb)} · ${target}` : t(action.verb);
}
