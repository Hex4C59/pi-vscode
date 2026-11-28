// 权限会话夹具：逐个控制连接退出，检查模式切换是否串行接续同一会话。
import type { WebviewToHost } from "../../src/contracts/sidebar";
import { createChatHost } from "../../src/host/vscode/chatBridge";
import type { AgentConnection, AgentEvent, AgentState } from "../../src/session/agentPort";
import { ChatSession } from "../../src/session/chatSession";
import type { SessionTarget } from "../../src/session/sessionHistory";

export type Mode = "read_only" | "confirm" | "auto";

/** 让异步连接在没有真实进程的测试里结算。 */
export async function flushPermissions() {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

/** 通过现有宿主入口选择模式，并可扣留旧进程的退出结果。 */
export function permissionSession(initial: Mode = "confirm", fileExists = true) {
  const remembered: Mode[] = [];
  const answers: Array<[string, string | boolean | null]> = [];
  const launches: Array<{
    target: SessionTarget;
    mode: Mode | undefined;
    emit(event: AgentEvent): void;
    disposed: boolean;
    holdExit: boolean;
    release(): void;
  }> = [];
  let failNext = false;
  const options = {
    workspace: { name: "fixture", path: "/workspace" },
    initialTarget: { kind: "continue" } as const,
    initialPermissionMode: initial,
    rememberPermissionMode: (mode: Mode) => remembered.push(mode),
    remember: () => {},
    fileExists: () => fileExists,
    openPort(target: SessionTarget, mode?: Mode) {
      return {
        open(emit: (event: AgentEvent) => void): AgentConnection {
          let release = () => {};
          const exited = new Promise<void>((resolve) => {
            release = resolve;
          });
          const control = { target, mode, emit, disposed: false, holdExit: false, release };
          launches.push(control);
          const state: AgentState & { permissionMode?: Mode } = {
            sessionId: "session-a",
            sessionFile: "/sessions/a.jsonl",
            model: { provider: "fixture", id: "model" },
            thinkingLevel: "high",
            permissionMode: mode,
          };
          return {
            getState: async () => {
              if (failNext) {
                failNext = false;
                throw new Error("预设启动失败");
              }
              return state;
            },
            getEntries: async () => ({
              leafId: "message-a",
              entries: [
                {
                  type: "message",
                  id: "message-a",
                  parentId: null,
                  message: { role: "user", text: "保留历史" },
                },
              ],
            }),
            submitPrompt: async () => "started",
            steer: async () => "queued",
            followUp: async () => "queued",
            clearQueue: async () => ({ steering: [], followUp: [] }),
            stop: async () => {},
            newSession: async () => ({ cancelled: false }),
            switchSession: async () => ({ cancelled: false }),
            setSessionName: async () => {},
            listCommands: async () => [],
            listModels: async () => [],
            setModel: async (model) => model,
            listThinkingLevels: async () => ["high"],
            setThinkingLevel: async () => {},
            answerDialog: (id, value) => {
              answers.push([id, value]);
            },
            dispose: () => {
              control.disposed = true;
              if (!control.holdExit) release();
              return exited;
            },
          };
        },
      };
    },
  };
  const session = new ChatSession(options);
  const host = createChatHost({
    session,
    attachments: undefined,
    pickImage: async () => undefined,
    pickDiagnostic: async () => undefined,
    readSelection: () => undefined,
    openSelection: async () => {},
    openPiTerminal: () => {},
    openFile: async () => {},
    openWritePreview: async () => {},
    showInputBox: async () => undefined,
    showQuickPick: async () => undefined,
    showInformationMessage: () => {},
  });
  const binding = host.bind(() => {});
  return {
    session,
    launches,
    answers,
    remembered,
    failNext: () => {
      failNext = true;
    },
    permissions: () =>
      (
        session.getSnapshot().status as unknown as {
          permissions?: { selected: Mode; applied?: Mode };
        }
      ).permissions,
    change: (mode: string) =>
      binding.receive({ type: "set_permission_mode", mode } as unknown as WebviewToHost),
    async close() {
      binding.dispose();
      for (const connection of launches) connection.release();
      session.dispose();
      await session.waitForExit();
    },
  };
}
