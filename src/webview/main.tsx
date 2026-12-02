// 挂载入口：获取一次 Webview API，把侧栏挂到 #root。
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { setLanguage } from "../shared/i18n";
import { ChatApp } from "./chatApp";
import "./styles/chat.css";
import type { SidebarWebviewApi } from "./useSidebar";

declare function acquireVsCodeApi(): SidebarWebviewApi;

// 一个页面只能 acquireVsCodeApi 一次，所以在这里取好再传给组件。
const api = acquireVsCodeApi();
setLanguage(document.documentElement.lang);
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ChatApp api={api} />
  </StrictMode>,
);
