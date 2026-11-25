// 文件查询：按输入框光标定位可以补全的 @ 片段。
export type FileReferenceQuery = { start: number; end: number; query: string };

/** 仅在单点光标前、空白之后或草稿开头寻找查询。 */
export function getFileReferenceQuery(
  draft: string,
  from: number,
  to: number,
): FileReferenceQuery | undefined {
  if (from !== to) return;
  let start = from;
  while (start > 0 && /\S/u.test(draft.charAt(start - 1))) start--;
  if (start !== from && draft[start] === "@") {
    return { start, end: from, query: draft.slice(start + 1, from) };
  }
}

/** 光标或关键词变化后，当前候选已不再适用。 */
export function sameFileReferenceQuery(a: FileReferenceQuery | undefined, b: FileReferenceQuery) {
  return a?.start === b.start && a.end === b.end && a.query === b.query;
}
