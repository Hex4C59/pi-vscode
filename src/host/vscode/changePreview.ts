// 写入预览：用当前待答项给 VS Code 提供两份只读文本。
import { t } from "../../shared/i18n";
import { basename } from "node:path";
import * as vscode from "vscode";
import type { AgentWritePreview } from "../../session/agentPort";

const scheme = "pi-write-preview";

/** 预览文档按审批 ID 定位，新的审批不会覆盖已经打开的 Diff。 */
export function createChangePreview(getPreview: (id: string) => AgentWritePreview | undefined) {
  const provider = vscode.workspace.registerTextDocumentContentProvider(scheme, {
    provideTextDocumentContent(uri) {
      const preview = getPreview(uri.query);
      if (!preview) return undefined;
      return uri.authority === "before" ? (preview.before ?? "") : preview.after;
    },
  });

  return {
    /** 用同一份审批的原文与拟写内容打开 VS Code Diff。 */
    async open(id: string, preview: AgentWritePreview) {
      const target = vscode.Uri.file(preview.path).with({ scheme, query: id });
      await vscode.commands.executeCommand(
        "vscode.diff",
        target.with({ authority: "before" }),
        target.with({ authority: "after" }),
        t("Pi 写入预览 · {0}", basename(preview.path)),
      );
    },
    /** 关闭窗口时解除只读文档提供器。 */
    dispose: () => provider.dispose(),
  };
}
