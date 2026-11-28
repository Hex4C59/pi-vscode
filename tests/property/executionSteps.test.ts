// 执行记录属性：分组后仍能还原原始顺序，文字或通知总能分隔相邻操作。
import fc from "fast-check";
import { expect, test } from "vitest";
import type { SidebarEntry } from "../../src/contracts/sidebar";
import { transcriptBlocks } from "../../src/webview/transcript/executionSteps";

test("EXEC-P01 折叠不影响记录顺序或内容，连续工具共用首步 ID", () => {
  fc.assert(
    fc.property(
      fc.array(
        fc.constantFrom("tool", "assistant", "user", "error", "notice") as fc.Arbitrary<
          SidebarEntry["kind"]
        >,
      ),
      (kinds) => {
        const entries: SidebarEntry[] = kinds.map((kind, id) =>
          kind === "tool"
            ? { id, kind, name: "read", input: "{}", output: "", status: "done" }
            : { id, kind, text: "内容" },
        );
        const blocks = transcriptBlocks(entries);
        const restored: SidebarEntry[] = [];
        for (const [i, block] of blocks.entries()) {
          if (block.kind === "execution") {
            expect(blocks[i - 1]?.kind).not.toBe("execution");
            expect(block.id).toBe(block.steps[0].id);
            restored.push(...block.steps);
          } else restored.push(block);
        }
        expect(restored).toEqual(entries);
      },
    ),
    { numRuns: 300 },
  );
});
