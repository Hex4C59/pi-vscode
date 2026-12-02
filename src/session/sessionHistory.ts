// 会话历史契约：用普通数据描述恢复目标和会话目录条目。

/** Pi 恢复会话的三种目标。 */
export type SessionTarget =
  { kind: "continue" } | { kind: "file"; path: string } | { kind: "id"; id: string };

/** 会话选择器展示的一条会话。 */
export interface SessionSummary {
  path: string;
  id: string;
  name?: string;
  firstMessage: string;
  messageCount: number;
  modified: string;
}

/** 按当前工作目录查询会话目录。 */
export interface SessionHistory {
  list(signal?: AbortSignal): Promise<SessionSummary[]>;
}
