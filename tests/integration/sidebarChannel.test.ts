// 页面通道测试：用注入的消息接口验证 ready 与解绑。
import { expect, test } from "vitest";
import type { HostToWebview } from "../../src/contracts/sidebar";
import { createSidebarChannel } from "../../src/webview/useSidebar";

type Listener = (event: { data: HostToWebview }) => void;

/** 可控的 Webview API：记录发出的消息和保存的草稿。 */
function createWebview() {
  const posted: unknown[] = [];
  const listeners = new Set<Listener>();
  return {
    posted,
    listenerCount: () => listeners.size,
    api: { postMessage: (message: unknown) => posted.push(message) },
    target: {
      addEventListener: (_type: "message", listener: Listener) => listeners.add(listener),
      removeEventListener: (_type: "message", listener: Listener) => listeners.delete(listener),
    },
    /** 模拟宿主下发一条消息。 */
    send(message: HostToWebview) {
      for (const listener of [...listeners]) listener({ data: message });
    },
  };
}

test("SIDEBAR-P01 页面通道先装监听再发 ready，卸载时解绑", () => {
  const webview = createWebview();
  const received: HostToWebview[] = [];
  const dispose = createSidebarChannel(
    webview.api,
    (message) => received.push(message),
    webview.target,
  );

  expect(webview.posted).toEqual([{ type: "ready" }]);
  expect(webview.listenerCount()).toBe(1);

  const snapshot: HostToWebview = {
    type: "snapshot",
    entries: [],
    status: {
      phase: "idle",
      permissions: { selected: "confirm", applied: "confirm" },
      actions: {
        canPrompt: true,
        canStop: false,
        canEnqueue: false,
        canManageSessions: true,
        canChangeSettings: true,
        canOpenPiTerminal: false,
      },
    },
  };
  webview.send(snapshot);
  expect(received).toEqual([snapshot]);

  dispose();
  expect(webview.listenerCount()).toBe(0);
  webview.send(snapshot);
  expect(received).toEqual([snapshot]);
});
