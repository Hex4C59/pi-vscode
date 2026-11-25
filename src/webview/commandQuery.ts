// 命令查询：定位草稿开头的命令名，补全时保留参数。
export type CommandQuery = { caret: number; end: number; query: string };

/** 单点光标在首个命令名内时，用前缀筛选候选。 */
export function getCommandQuery(draft: string, from: number, to: number): CommandQuery | undefined {
  if (!draft.startsWith("/") || from !== to || from < 1) return;
  const space = draft.search(/\s/u);
  const end = space === -1 ? draft.length : space;
  if (from <= end) return { caret: from, end, query: draft.slice(1, from) };
}

/** 光标和命令名范围都相同才沿用当前查询。 */
export function sameCommandQuery(a: CommandQuery | undefined, b: CommandQuery) {
  return a?.caret === b.caret && a.end === b.end && a.query === b.query;
}

/** 替换完整命令名，以免光标右侧的命令字符残留。 */
export function completeCommand(draft: string, query: CommandQuery, name: string) {
  return `/${name}${draft.slice(query.end)}`;
}
