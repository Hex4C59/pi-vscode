// 编辑器标题栏验收：点击 Pi 图标打开辅助侧栏。
import { expect } from "vitest";
import { scenario } from "./scenario";

scenario(
  "E2E-33",
  "从编辑器标题栏用 Pi 图标打开侧栏",
  async ({ ui, desktop, directory, artifacts, step }) => {
    await step("打开文件并收起辅助侧栏", async () => {
      await ui.openEditorFile("fixture.txt");
      await ui.hideSidebar();
    });
    await step("确认标题栏显示 Pi 图标并点击", async () => {
      const action = await ui.editorTitlePiAction();
      expect(action.text).toBe("");
      expect(action.width).toBeGreaterThanOrEqual(16);
      expect(action.height).toBeGreaterThanOrEqual(16);
      expect([action.backgroundImage, action.maskImage].some((value) => value !== "none")).toBe(
        true,
      );
      artifacts.push(await desktop.screenshot(directory, "editor-title-icon.png"));
      await ui.clickEditorTitlePiAction();
      await ui.attachSidebar();
      await ui.waitForModel();
    });
  },
);
