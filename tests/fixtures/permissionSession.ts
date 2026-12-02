// 权限会话夹具：逐个控制连接退出，检查模式切换是否串行接续同一会话。
import { createChatHost } from "../../src/host/vscode/chatBridge";
import type { AgentConnection, AgentEvent, AgentState } from "../../src/session/agentPort";
import { ChatSession } from "../../src/session/chatSession";
import type { SessionTarget } from "../../src/session/sessionHistory";

/** 让异步连接在没有真实进程的测试里结算。 */
export async function flushPermissions() {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

/** 通过现有宿主入口选择模式，并可扣留旧进程的退出结果。 */
export function permissionSession(commands: string[] = []) {
  const submissions: string[] = [];
  const answers: Array<[string, string | boolean | null]> = [];
  const launches: Array<{
    target: SessionTarget;
    emit(event: AgentEvent): void;
    disposed: boolean;
    holdExit: boolean;
    release(): void;
  }> = [];
  let failNext = false;
  const options = {
    workspace: { name: "fixture", path: "/workspace" },
    initialTarget: { kind: "continue" } as const,
    remember: () => {},
    openPort(target: SessionTarget) {
      return {
        open(emit: (event: AgentEvent) => void): AgentConnection {
          let release = () => {};
          const exited = new Promise<void>((resolve) => {
            release = resolve;
          });
          const control = { target, emit, disposed: false, holdExit: false, release };
          launches.push(control);
          const state: AgentState = {
            sessionId: "session-a",
            sessionFile: "/sessions/a.jsonl",
            model: { provider: "fixture", id: "model" },
            thinkingLevel: "high",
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
            submitPrompt: async (text) => {
              submissions.push(text);
              return "handled";
            },
            steer: async () => "queued",
            followUp: async () => "queued",
            clearQueue: async () => ({ steering: [], followUp: [] }),
            stop: async () => {},
            newSession: async () => ({ cancelled: false }),
            switchSession: async () => ({ cancelled: false }),
            setSessionName: async () => {},
            listCommands: async () =>
              commands.map((name) => ({
                name,
                description: name,
                source: "extension",
                sourceInfo: {
                  path: "permissions.ts",
                  source: "fixture",
                  scope: "user",
                  origin: "package",
                },
              })),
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
    writeClipboard: async () => {},
    openFile: async () => {},
    openWritePreview: async () => {},
    showQuickPick: async () => undefined,
    showInformationMessage: () => {},
  });
  const binding = host.bind(() => {});
  return {
    session,
    launches,
    answers,
    submissions,
    failNext: () => {
      failNext = true;
    },
    open: () => binding.receive({ type: "open_permissions" }),
    async close() {
      binding.dispose();
      for (const connection of launches) connection.release();
      session.dispose();
      await session.waitForExit();
    },
  };
}
