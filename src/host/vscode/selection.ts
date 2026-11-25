// 选区：把编辑器里的选中文本写成草稿片段，并按工作区根目录校验归属。
import * as path from "node:path";
import type * as vscode from "vscode";

/** 工作区归属由调用方提供；测试不必启动 VS Code。 */
export type OwnerOf = (editor: vscode.TextEditor) => vscode.WorkspaceFolder | undefined;

/** 从编辑器读取选区；不在 Pi 工作区或没有选区时返回 undefined。 */
export function readSelection(
  editor: vscode.TextEditor | undefined,
  folder: vscode.WorkspaceFolder | undefined,
  ownerOf: OwnerOf,
): string | undefined {
  if (!editor || !folder || editor.document.isClosed || editor.selection.isEmpty) return undefined;
  if (ownerOf(editor)?.uri.toString() !== folder.uri.toString()) return undefined;

  const selection = editor.document.getText(editor.selection);
  const file = path.relative(folder.uri.fsPath, editor.document.uri.fsPath);
  // 选区里也可能含 Markdown 代码围栏，外层围栏要更长。
  const longestFence = (selection.match(/`+/g) ?? []).reduce(
    (length, run) => Math.max(length, run.length),
    2,
  );
  const fence = "`".repeat(longestFence + 1);
  const { start, end } = editor.selection;
  const lastLine = end.line > start.line && end.character === 0 ? end.line : end.line + 1;
  return `${file}:${start.line + 1}-${lastLine}\n${fence}\n${selection}\n${fence}`;
}
