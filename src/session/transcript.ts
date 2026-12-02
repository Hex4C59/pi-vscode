// 记录：把 Pi 的持久条目和实时事件整理成侧栏使用的聊天与工具记录。
import { t } from "../shared/i18n";
import type { AgentHistory, AssistantMetadata } from "./agentPort";

type ToolEntry = Extract<TranscriptEntry, { kind: "tool" }>;
type TextEntry = Exclude<TranscriptEntry, ToolEntry>;
const outputLimit = 12_000;

/** 侧栏记录；页面会按 id 增量更新同一条记录。 */
export type TranscriptEntry =
  | { id: number; kind: "user"; text: string; timestamp?: number }
  | ({ id: number; kind: "assistant"; text: string } & AssistantMetadata)
  | { id: number; kind: "notice" | "error"; text: string }
  | {
      id: number;
      kind: "tool";
      name: string;
      input: string;
      output: string;
      status: "running" | "done" | "error" | "stopped";
      durationMs?: number;
    };

function preview(text: string) {
  return text.length > outputLimit ? t("{0}\n…（已截断）", text.slice(0, outputLimit)) : text;
}

function copy(entry: TranscriptEntry): TranscriptEntry {
  return { ...entry };
}

/** 保存一个窗口的聊天记录，实时增量与 Pi 历史都走同一套折叠规则。 */
export class Transcript {
  private entries: TranscriptEntry[] = [];
  private readonly tools = new Map<string, ToolEntry>();
  private assistant?: TextEntry;
  private assistantStart?: AssistantMetadata;
  private runError?: string;
  private nextId = 0;

  /** 清空当前记录，开始另一条会话。 */
  clear() {
    this.entries = [];
    this.tools.clear();
    this.assistant = undefined;
    this.assistantStart = undefined;
    this.runError = undefined;
  }

  /** 返回可以交给页面的副本。 */
  snapshot(): TranscriptEntry[] {
    return this.entries.map(copy);
  }

  /** 用 Pi 的活跃分支替换当前记录。 */
  replace(history: AgentHistory) {
    this.clear();
    const byId = new Map(history.entries.map((entry) => [entry.id, entry]));
    const branch: typeof history.entries = [];
    let current = history.leafId;
    while (current) {
      const entry = byId.get(current);
      if (!entry) break;
      branch.push(entry);
      current = entry.parentId;
    }
    branch.reverse();
    for (const entry of branch) {
      if (entry.type !== "message") continue;
      const { message } = entry;
      if (message.role === "user") this.recordUser(message.text, message.timestamp);
      else if (message.role === "assistant") {
        if (message.text || message.metadata?.totalTokens)
          this.writeText("assistant", message.text, message.metadata);
        for (const tool of message.tools) this.startTool(tool.id, tool.name, tool.input);
        if (message.error) this.runError = message.error;
      } else {
        if (!this.tools.has(message.callId)) this.startTool(message.callId, message.name, "");
        this.endTool(message.callId, message.output, message.isError, message.durationMs);
      }
    }
    // 没有工具结果的调用说明当时被中止或异常结束。
    for (const tool of this.tools.values()) this.setEntry({ ...tool, status: "error" });
    this.tools.clear();
    this.runError = undefined;
  }

  /** 添加一条不需要增量更新的记录。 */
  append(kind: TextEntry["kind"], text: string): TranscriptEntry {
    return copy(this.writeText(kind, preview(text)));
  }

  /** 用 Pi 投递的消息写入用户记录，已显示的提问沿用原 ID。 */
  recordUser(text: string, timestamp?: number, id?: number): TranscriptEntry {
    return copy(
      this.writeText("user", preview(text), timestamp === undefined ? {} : { timestamp }, id),
    );
  }

  /** 有文字增量时再显示助手，单纯调用工具不会产生空的回复行。 */
  startAssistant(metadata: AssistantMetadata) {
    this.assistantStart = metadata;
  }

  /** 追加助手流式文本，首次出现时创建记录。 */
  appendAssistantDelta(text: string): TranscriptEntry {
    this.assistant = this.writeText(
      "assistant",
      (this.assistant?.text ?? "") + text,
      this.assistantStart,
      this.assistant?.id,
    );
    return copy(this.assistant);
  }

  /** 用最终助手消息校正正文和元数据。 */
  finishAssistant(
    text: string,
    error?: string,
    metadata?: AssistantMetadata,
  ): TranscriptEntry | undefined {
    this.runError = error;
    const id = this.assistant?.id;
    this.assistant = undefined;
    this.assistantStart = undefined;
    if (id === undefined && !text && !metadata?.totalTokens) return undefined;
    return copy(this.writeText("assistant", text, metadata, id));
  }

  /** 工具开始时创建卡片，后续按调用 ID 更新。 */
  startTool(callId: string, name: string, input: string): TranscriptEntry {
    const entry: ToolEntry = {
      id: ++this.nextId,
      kind: "tool",
      name,
      input: preview(input),
      output: "",
      status: "running",
    };
    this.tools.set(callId, entry);
    this.entries.push(entry);
    return copy(entry);
  }

  /** 更新工具的部分输出。 */
  updateTool(callId: string, output: string): TranscriptEntry | undefined {
    const entry = this.tools.get(callId);
    if (!entry) return undefined;
    const next = { ...entry, output: preview(output) };
    this.tools.set(callId, next);
    this.setEntry(next);
    return copy(next);
  }

  /** 结束工具并记录成功或失败。 */
  endTool(
    callId: string,
    output: string,
    isError: boolean,
    durationMs?: number,
  ): TranscriptEntry | undefined {
    const entry = this.tools.get(callId);
    if (!entry) return undefined;
    const next = {
      ...entry,
      output: preview(output),
      status: isError ? "error" : "done",
      ...(durationMs !== undefined && { durationMs }),
    } as ToolEntry;
    this.tools.delete(callId);
    this.setEntry(next);
    return copy(next);
  }

  /** 收尾本轮仍未完成的工具，并返回需要发给页面的记录。 */
  finishRun(aborted: boolean): TranscriptEntry[] {
    this.assistant = undefined;
    this.assistantStart = undefined;
    const changed: TranscriptEntry[] = [];
    for (const tool of [...this.tools.values()]) {
      const next = { ...tool, status: aborted ? "stopped" : "error" } as ToolEntry;
      this.setEntry(next);
      changed.push(copy(next));
    }
    this.tools.clear();
    if (this.runError && !aborted) changed.push(this.append("error", this.runError));
    this.runError = undefined;
    return changed;
  }

  private writeText(
    kind: TextEntry["kind"],
    text: string,
    metadata?: AssistantMetadata,
    id?: number,
  ): TextEntry {
    const entry = { id: id ?? ++this.nextId, kind, text, ...metadata };
    if (id === undefined) this.entries.push(entry);
    else this.setEntry(entry);
    return entry;
  }

  private setEntry(next: TranscriptEntry) {
    // 当前记录只追加或整段清空，ID 与首条 ID 的差就是数组位置。
    this.entries[next.id - this.entries[0].id] = next;
  }
}
