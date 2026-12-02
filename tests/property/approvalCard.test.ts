// 审批预览属性：命令中的换行、模板前缀和标点都属于命令自身。
import fc from "fast-check";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { DialogView } from "../../src/webview/dialogView";
import { sandboxTitle } from "../fixtures/sandboxApproval";

test("沙盒审批显示完整命令，命令内的字段名不会产生新的审批字段", () => {
  fc.assert(
    fc.property(
      fc.array(fc.constantFrom("printf", "\\", "'", '"', "\nReason: ", "\nScope: ", " ", "<", "&")),
      (parts) => {
        const command = parts.join("");
        const html = renderToStaticMarkup(
          createElement(DialogView, {
            dialog: {
              id: "probe",
              method: "select",
              title: sandboxTitle(command),
              options: ["Allow once", "Deny"],
            },
            onAnswer: () => {},
            onOpenWritePreview: () => {},
          }),
        );
        expect(html).toContain(renderToStaticMarkup(createElement("code", null, command)));
      },
    ),
  );
});
