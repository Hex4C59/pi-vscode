// 语言属性测试：所有译文保留参数，路径和用户文字中的占位符保持原样。
import fc from "fast-check";
import { expect, test } from "vitest";
import { translate } from "../../src/shared/i18n";
import { en } from "../../src/shared/locales/en";

test("LANGUAGE-P01 每条英文译文保留原文占位符", () => {
  const slots = (text: string) => [...text.matchAll(/\{\d+\}/g)].map(([slot]) => slot).sort();
  for (const [source, translation] of Object.entries(en)) {
    expect(slots(translation), source).toEqual(slots(source));
  }
});

test("LANGUAGE-P02 插入的原文不被重复解释", () => {
  fc.assert(
    fc.property(fc.constantFrom("en" as const, "zh-CN" as const), fc.string(), (language, text) => {
      const value = text + "{0}$&<用户>";
      expect(translate(language, "移除引用 {0}", value)).toBe(
        (language === "en" ? "Remove reference " : "移除引用 ") + value,
      );
    }),
  );
});
