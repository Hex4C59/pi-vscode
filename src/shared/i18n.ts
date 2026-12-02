// 界面语言：按当前配置取文案，在翻译后插入路径、名称等原始值。
import { en } from "./locales/en";

export type MessageKey = keyof typeof en;
type Catalog = Record<MessageKey, string>;
const languages = {
  "zh-CN": { label: "简体中文", messages: null },
  en: { label: "English", messages: en },
} satisfies Record<string, { label: string; messages: Catalog | null }>;
export type InterfaceLanguage = keyof typeof languages;
export const languageOptions = Object.entries(languages).map(([value, { label }]) => ({
  value,
  label,
}));
let current: InterfaceLanguage = "zh-CN";

export function isLanguage(value: unknown): value is InterfaceLanguage {
  return typeof value === "string" && Object.hasOwn(languages, value);
}

export function getLanguage() {
  return current;
}

export function setLanguage(value: unknown) {
  current = isLanguage(value) ? value : "zh-CN";
  return current;
}

/** 只替换模板自身的占位符，参数中包含花括号时仍按原文显示。 */
export function translate(
  language: InterfaceLanguage,
  key: MessageKey,
  ...values: unknown[]
): string {
  const template = languages[language].messages?.[key] ?? key;
  return values.length
    ? template.replace(/\{(\d+)\}/g, (_, i: string) => String(values[Number(i)]))
    : template;
}

export function t(key: MessageKey, ...values: unknown[]) {
  return translate(current, key, ...values);
}
