// 页面通道：先监听宿主再发送 ready，声明 Webview 保存的草稿数据。
import type { HostToWebview, SidebarFileReference, WebviewToHost } from "../contracts/sidebar";

type SavedDraft = { draft: string; fileScope: string; fileReferences: SidebarFileReference[] };

/** VS Code 只给消息读写能力，消息监听挂在 window 上。 */
export interface SidebarWebviewApi {
  postMessage(message: WebviewToHost): void;
  getState(): SavedDraft | undefined;
  setState(state: SavedDraft): void;
}

/** 页面用来监听宿主消息的目标；真实环境是 window，测试可传替身。 */
export interface MessageTarget {
  addEventListener(type: "message", listener: (event: { data: HostToWebview }) => void): void;
  removeEventListener(type: "message", listener: (event: { data: HostToWebview }) => void): void;
}

/** React 侧栏使用的页面通道；先装监听，再发 ready，避免漏掉首条快照。 */
export function createSidebarChannel(
  api: Pick<SidebarWebviewApi, "postMessage">,
  receive: (message: HostToWebview) => void,
  target: MessageTarget = window,
) {
  const listener = (event: { data: HostToWebview }) => receive(event.data);
  // 先监听再 ready：宿主收到 ready 后会立刻发快照。
  target.addEventListener("message", listener);
  api.postMessage({ type: "ready" });
  return () => target.removeEventListener("message", listener);
}
