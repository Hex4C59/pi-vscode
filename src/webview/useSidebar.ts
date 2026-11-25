// 页面通道：监听宿主消息、发送 ready，并把草稿存进 Webview 的状态。
import type { HostToWebview, WebviewToHost } from "../contracts/sidebar";

/** VS Code 只给消息读写能力，消息监听挂在 window 上。 */
export interface SidebarWebviewApi {
  postMessage(message: WebviewToHost): void;
  getState(): { draft: string } | undefined;
  setState(state: { draft: string }): void;
}

/** 页面用来监听宿主消息的目标；真实环境是 window，测试可传替身。 */
export interface MessageTarget {
  addEventListener(type: "message", listener: (event: { data: HostToWebview }) => void): void;
  removeEventListener(type: "message", listener: (event: { data: HostToWebview }) => void): void;
}

/** React 侧栏使用的页面通道；先装监听，再发 ready，避免漏掉首条快照。 */
export function createSidebarChannel(
  api: SidebarWebviewApi,
  receive: (message: HostToWebview) => void,
  target: MessageTarget = window,
) {
  const listener = (event: { data: HostToWebview }) => receive(event.data);
  // 先监听再 ready：宿主收到 ready 后会立刻发快照。
  target.addEventListener("message", listener);
  api.postMessage({ type: "ready" });
  return {
    draft: api.getState()?.draft ?? "",
    /** 用户或宿主改了草稿；保存后重开侧栏才能恢复。 */
    saveDraft(draft: string) {
      this.draft = draft;
      api.setState({ draft });
    },
    /** 组件卸载时移除监听，避免旧页面继续接收消息。 */
    dispose() {
      target.removeEventListener("message", listener);
    },
  };
}
