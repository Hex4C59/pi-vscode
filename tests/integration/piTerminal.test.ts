// 终端入口测试：验证 Pi 启动参数交给 VS Code，窗口释放时可清理终端。
import { expect, test, vi } from "vitest";
import { openPiTerminal } from "../../src/host/vscode/piTerminal";

const { createTerminal, terminal } = vi.hoisted(() => {
  const terminal = { show: vi.fn(), dispose: vi.fn() };
  return { terminal, createTerminal: vi.fn(() => terminal) };
});
vi.mock("vscode", () => ({ window: { createTerminal } }));

test("T018 用独立参数显示 Pi 终端并登记释放", () => {
  const launch = {
    shellPath: "/fixture with spaces/node",
    shellArgs: ["/fixture pi/cli.js", "--no-session"],
    cwd: "/workspace with spaces",
    env: { PI_CODING_AGENT_DIR: "/fixture config" },
  };
  const subscriptions: { dispose(): void }[] = [];

  openPiTerminal(launch, subscriptions);

  expect(createTerminal).toHaveBeenCalledExactlyOnceWith({
    name: "Pi",
    ...launch,
    isTransient: true,
  });
  expect(terminal.show).toHaveBeenCalledOnce();
  expect(subscriptions).toEqual([terminal]);
});
