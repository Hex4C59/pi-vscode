// 对话框测试扩展：四条命令各触发一种 Pi 提示，拿到答复后只报一次结果。
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export const dialogCommand = {
  select: "fixture-dialog-select",
  confirm: "fixture-dialog-confirm",
  input: "fixture-dialog-input",
  editor: "fixture-dialog-editor",
} as const;

export const dialogTitle = {
  select: "AC-02 选择提示",
  confirm: "AC-02 确认提示",
  input: "AC-02 文本提示",
  editor: "AC-02 编辑提示",
} as const;

export const dialogOptions = ["选项甲", "选项乙"];
export const dialogMessage = "请确认继续";
export const dialogPlaceholder = "请输入内容";
export const dialogPrefill = "第一行\n第二行";

/** 命令的预设答复，测试按它断言侧栏显示的结果。 */
export const dialogAnswer = {
  select: dialogOptions[0],
  confirm: true,
  input: "AC-02 输入内容",
  editor: `${dialogPrefill}\n补充行`,
} as const;

/** 结果文本由扩展和测试共用一份格式，避免两边各写一遍。 */
export function dialogResult(method: keyof typeof dialogCommand, value: string | boolean) {
  const text = typeof value === "string" ? value.replaceAll("\n", " / ") : String(value);
  return `AC-02 ${method} 已完成：${text}`;
}

/** 注册四条对话框命令，取消或拒绝时不再报告结果。 */
export default function dialogs(pi: ExtensionAPI) {
  pi.registerCommand(dialogCommand.select, {
    description: "AC-02 选择提示",
    handler: async (_args, ctx) => {
      const choice = await ctx.ui.select(dialogTitle.select, dialogOptions);
      if (choice === undefined) return;
      ctx.ui.notify(dialogResult("select", choice), "info");
    },
  });

  pi.registerCommand(dialogCommand.confirm, {
    description: "AC-02 确认提示",
    handler: async (_args, ctx) => {
      const confirmed = await ctx.ui.confirm(dialogTitle.confirm, dialogMessage);
      // 取消和拒绝都返回 false，只有确认才报告结果。
      if (!confirmed) return;
      ctx.ui.notify(dialogResult("confirm", confirmed), "info");
    },
  });

  pi.registerCommand(dialogCommand.input, {
    description: "AC-02 文本提示",
    handler: async (_args, ctx) => {
      const value = await ctx.ui.input(dialogTitle.input, dialogPlaceholder);
      if (value === undefined) return;
      ctx.ui.notify(dialogResult("input", value), "info");
    },
  });

  pi.registerCommand(dialogCommand.editor, {
    description: "AC-02 编辑提示",
    handler: async (_args, ctx) => {
      const value = await ctx.ui.editor(dialogTitle.editor, dialogPrefill);
      if (value === undefined) return;
      ctx.ui.notify(dialogResult("editor", value), "info");
    },
  });
}
