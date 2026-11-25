// 输入区测试：Enter 提交、Shift+Enter 换行、输入法组词期间不提交。
import { expect, test } from "vitest";
import { shouldSubmit } from "../../src/webview/composer";

test("COMPOSER-P01 Enter 提交，Shift+Enter 和输入法组词不提交", () => {
  const base = { key: "Enter", shiftKey: false, isComposing: false, keyCode: 13 };
  expect(shouldSubmit(base)).toBe(true);
  expect(shouldSubmit({ ...base, shiftKey: true })).toBe(false);
  expect(shouldSubmit({ ...base, isComposing: true })).toBe(false);
  // 输入法在某些浏览器里仍报 keyCode 229，必须一起拦住。
  expect(shouldSubmit({ ...base, keyCode: 229 })).toBe(false);
  expect(shouldSubmit({ ...base, key: "a" })).toBe(false);
});
