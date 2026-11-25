// 选区：从文件编辑器捕获当前范围和未保存的文本。
import type * as vscode from "vscode";

type Position = { line: number; character: number };

export interface SelectionLocation {
  file: string;
  start: Position;
  end: Position;
}

export interface SelectionSnapshot extends SelectionLocation {
  text: string;
}

/** 读取主选区，离开编辑器后也能按原位置和原文本使用。 */
export function readSelection(
  editor: vscode.TextEditor | undefined,
): SelectionSnapshot | undefined {
  if (!editor || editor.document.isClosed || editor.selection.isEmpty) return undefined;
  const { document, selection } = editor;
  if (document.uri.scheme !== "file") return undefined;
  const { start, end } = selection;
  return {
    file: document.uri.fsPath,
    start: { line: start.line, character: start.character },
    end: { line: end.line, character: end.character },
    text: document.getText(selection),
  };
}
