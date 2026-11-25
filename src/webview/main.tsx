// 挂载入口：获取一次 Webview API，把侧栏挂到 #root。
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { WebviewToHost } from "../contracts/sidebar";
import { ChatApp } from "./chatApp";
import type { SidebarWebviewApi } from "./useSidebar";

declare function acquireVsCodeApi(): {
  postMessage(message: WebviewToHost): void;
  getState(): { draft: string } | undefined;
  setState(state: { draft: string }): void;
};

// 一个页面只能 acquireVsCodeApi 一次，所以在这里取好再传给组件。
const api = acquireVsCodeApi() as unknown as SidebarWebviewApi;
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ChatApp api={api} />
  </StrictMode>,
);
