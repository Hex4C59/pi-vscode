// 页面通道测试：用注入的消息接口验证 ready、草稿持久化和解绑。
import { expect, test } from "vitest";
import type { HostToWebview } from "../../src/contracts/sidebar";
import { createSidebarChannel } from "../../src/webview/useSidebar";

type Listener = (event: { data: HostToWebview }) => void;

/** 可控的 Webview API：记录发出的消息和保存的草稿。 */
function createWebview(initial?: { draft: string }) {
  const posted: unknown[] = [];
  const saved: Array<{ draft: string }> = [];
  const listeners = new Set<Listener>();
  return {
    posted,
    saved,
    listenerCount: () => listeners.size,
    api: {
      postMessage: (message: unknown) => posted.push(message),
      getState: () => initial,
      setState: (state: { draft: string }) => saved.push(state),
    },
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
  const webview = createWebview({ draft: "恢复的草稿" });
  const received: HostToWebview[] = [];
  const channel = createSidebarChannel(
    webview.api,
    (message) => received.push(message),
    webview.target,
  );

  expect(channel.draft).toBe("恢复的草稿");
  expect(webview.posted).toEqual([{ type: "ready" }]);
  expect(webview.listenerCount()).toBe(1);

  const snapshot: HostToWebview = {
    type: "snapshot",
    entries: [],
    status: {
      phase: "idle",
      actions: {
        canPrompt: true,
        canStop: false,
        canManageSessions: true,
        canChangeSettings: true,
        canOpenPiTerminal: false,
      },
    },
  };
  webview.send(snapshot);
  expect(received).toEqual([snapshot]);

  channel.saveDraft("新的草稿");
  expect(channel.draft).toBe("新的草稿");
  expect(webview.saved.at(-1)).toEqual({ draft: "新的草稿" });

  channel.dispose();
  expect(webview.listenerCount()).toBe(0);
  webview.send(snapshot);
  expect(received).toEqual([snapshot]);
});
