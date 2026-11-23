// 记录：把 Pi 的持久条目和实时事件整理成侧栏使用的聊天与工具记录。
import type { AgentHistory } from "./agentPort";

type ToolEntry = Extract<TranscriptEntry, { kind: "tool" }>;
type TextEntry = Exclude<TranscriptEntry, ToolEntry>;
const outputLimit = 12_000;

/** 侧栏记录；页面会按 id 增量更新同一条记录。 */
export type TranscriptEntry =
  | { id: number; kind: "user" | "assistant" | "notice" | "error"; text: string }
  | {
      id: number;
      kind: "tool";
      name: string;
      input: string;
      output: string;
      status: "running" | "done" | "error" | "stopped";
    };

function preview(text: string) {
  return text.length > outputLimit ? `${text.slice(0, outputLimit)}\n…（已截断）` : text;
}

function copy(entry: TranscriptEntry): TranscriptEntry {
  return { ...entry };
}

/** 保存一个窗口的聊天记录，实时增量与 Pi 历史都走同一套折叠规则。 */
export class Transcript {
  private entries: TranscriptEntry[] = [];
  private readonly tools = new Map<string, ToolEntry>();
  private assistant?: TextEntry;
  private runError?: string;
  private nextId = 0;

  /** 清空当前记录，开始另一条会话。 */
  clear() {
    this.entries = [];
    this.tools.clear();
    this.assistant = undefined;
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
      if (message.role === "user") this.append("user", message.text);
      else if (message.role === "assistant") {
        if (message.text) this.append("assistant", message.text);
        for (const tool of message.tools) this.startTool(tool.id, tool.name, tool.input);
        if (message.error) this.runError = message.error;
      } else this.endResult(message.callId, message.name, message.output, message.isError);
    }
    // 没有工具结果的调用说明当时被中止或异常结束。
    for (const tool of [...this.tools.values()])
      this.setTool(tool.id, { ...tool, status: "error" });
    this.tools.clear();
    this.runError = undefined;
  }

  /** 添加一条不需要增量更新的记录。 */
  append(kind: TextEntry["kind"], text: string): TranscriptEntry {
    const entry: TextEntry = { id: ++this.nextId, kind, text: preview(text) };
    this.entries.push(entry);
    return copy(entry);
  }

  /** 追加助手流式文本，首次出现时创建记录。 */
  appendAssistantDelta(text: string): TranscriptEntry {
    if (!this.assistant) {
      this.assistant = { id: ++this.nextId, kind: "assistant", text: "" };
      this.entries.push(this.assistant);
    }
    this.assistant = { ...this.assistant, text: this.assistant.text + text };
    this.setEntry(this.assistant);
    return copy(this.assistant);
  }

  /** 用最终助手消息校正流式文本。 */
  finishAssistant(text: string, error?: string): TranscriptEntry | undefined {
    this.runError = error;
    if (!this.assistant) {
      if (!text) return undefined;
      this.assistant = { id: ++this.nextId, kind: "assistant", text: preview(text) };
      this.entries.push(this.assistant);
      const result = copy(this.assistant);
      this.assistant = undefined;
      return result;
    }
    this.assistant = { ...this.assistant, text: preview(text) };
    this.setEntry(this.assistant);
    const result = copy(this.assistant);
    this.assistant = undefined;
    return result;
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
  endTool(callId: string, output: string, isError: boolean): TranscriptEntry | undefined {
    const entry = this.tools.get(callId);
    if (!entry) return undefined;
    const next = {
      ...entry,
      output: preview(output),
      status: isError ? "error" : "done",
    } as ToolEntry;
    this.tools.delete(callId);
    this.setEntry(next);
    return copy(next);
  }

  /** 收尾本轮仍未完成的工具，并返回需要发给页面的记录。 */
  finishRun(aborted: boolean): TranscriptEntry[] {
    this.assistant = undefined;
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

  private endResult(callId: string, name: string, output: string, isError: boolean) {
    if (!this.tools.has(callId)) this.startTool(callId, name, "");
    this.endTool(callId, output, isError);
  }

  private setTool(id: number, entry: ToolEntry) {
    for (const [callId, tool] of this.tools) if (tool.id === id) this.tools.set(callId, entry);
    this.setEntry(entry);
  }

  private setEntry(next: TranscriptEntry) {
    const index = this.entries.findIndex((entry) => entry.id === next.id);
    if (index !== -1) this.entries[index] = next;
  }
}
