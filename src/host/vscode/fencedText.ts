// 文本围栏：保留选区或文件的正文，正文里的反引号不会提前闭合围栏。
export function fencedText(text: string): string {
  const longest = (text.match(/`+/g) ?? []).reduce(
    (length, run) => Math.max(length, run.length),
    2,
  );
  const fence = "`".repeat(longest + 1);
  return `${fence}\n${text}\n${fence}`;
}
