// 诊断选择用例：从编辑器快照直接添加或在候选中选择一项。
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAttachments } from "../../src/host/vscode/attachments";
import { expect, test, vi } from "vitest";
import {
  pickDiagnostic,
  type DiagnosticEditor,
  type DiagnosticCandidate,
} from "../../src/host/vscode/diagnostics";
import { referenceLabel } from "../../src/contracts/sidebar";

const editor: DiagnosticEditor = {
  file: "/workspace/main.ts",
  line: 1,
  version: 7,
  readLines: () => "未保存代码",
};
const range = { start: { line: 1, character: 2 }, end: { line: 2, character: 0 } };
const diagnostic = (severity: DiagnosticCandidate["severity"]) => ({
  severity,
  range,
  message: "请检查此表达式",
});

test.each([
  [0, "Error", "错误"],
  [1, "Warning", "警告"],
  [2, "Information", "信息"],
  [3, "Hint", "提示"],
] as const)("DIAGNOSTIC-02 单一等级 %s 直接添加并带完整快照", async (level, severity, label) => {
  const choose = vi.fn();
  const snapshot = await pickDiagnostic(editor, [diagnostic(level)], choose);
  expect(snapshot).toEqual({
    file: editor.file,
    startLine: 2,
    endLine: 2,
    severity,
    message: "请检查此表达式",
    codeText: "未保存代码",
  });
  const root = await mkdtemp(join(tmpdir(), "pi-diagnostic-severity-"));
  try {
    const file = join(root, "main.ts");
    await writeFile(file, "磁盘内容");
    const attachments = createAttachments({ root, owns: () => true, findFiles: async () => [] });
    const ref = await attachments.addDiagnostic({ ...snapshot!, file });
    expect(referenceLabel(ref)).toContain(label);
    const { text } = await attachments.preparePrompt("解释这条诊断", [ref.id]);
    expect(text).toContain(`main.ts:2 · ${severity}`);
    expect(text).toContain("请检查此表达式");
    expect(text).toContain("未保存代码");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
  expect(choose).not.toHaveBeenCalled();
});

test("DIAGNOSTIC-03 候选显示位置与等级，允许选择最后的提示", async () => {
  const items = ([3, 2, 1, 0] as const).map(diagnostic);
  const snapshot = await pickDiagnostic(editor, items, async (choices) => {
    expect(choices.map((item) => item.label)).toEqual(
      ["错误", "警告", "信息", "提示"].map((label) => expect.stringContaining(label)),
    );
    for (const choice of choices) {
      expect(choice.label).toContain("2:3");
      expect(choice.detail).toBe("请检查此表达式");
    }
    return choices.at(-1);
  });
  expect(snapshot?.severity).toBe("Hint");
});

test("DIAGNOSTIC-04 无候选、取消和版本变化", async () => {
  const items = [diagnostic(0), diagnostic(1)];
  const cancel = async () => undefined;
  await expect(pickDiagnostic(editor, [], cancel)).rejects.toThrow("光标");
  await expect(pickDiagnostic(editor, items, cancel)).resolves.toBeUndefined();
  const changed = { ...editor };
  await expect(
    pickDiagnostic(changed, items, async (choices) => {
      changed.version++;
      return choices[0];
    }),
  ).rejects.toThrow("重新选择");
});
