// 页面语言：让按消息缓存的历史记录和代码块也能在设置变更时刷新。
import { createContext, useContext } from "react";
import { translate, type InterfaceLanguage, type MessageKey } from "../shared/i18n";

export const LanguageContext = createContext<InterfaceLanguage>("zh-CN");

export function useTranslation() {
  const language = useContext(LanguageContext);
  return (key: MessageKey, ...values: unknown[]) => translate(language, key, ...values);
}
