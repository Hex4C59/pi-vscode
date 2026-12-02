// 命令补全集成用例：核对当前会话的扩展命令和候选回执归属。
import { setImmediate as flushIo } from "node:timers/promises";
import { expect, test } from "vitest";
import type { HostToWebview } from "../../src/contracts/sidebar";
import { createChatHost } from "../../src/host/vscode/chatBridge";
import type { AgentCommand } from "../../src/session/agentPort";
import { ChatSession } from "../../src/session/chatSession";
import { createSettingsFixture } from "../fixtures/settingsSession";

const project: AgentCommand = {
  name: "fixture-verify",
  description: "选择 UTF-8 文本",
  source: "extension",
  sourceInfo: {
    path: "/workspace/.pi/check.ts",
    source: "local",
    scope: "project",
    origin: "top-level",
  },
};
const commands: AgentCommand[] = [
  project,
  { ...project, name: "fixture-template", source: "prompt" },
  { ...project, name: "fixture-skill", source: "skill" },
  {
    ...project,
    name: "user-help",
    description: undefined,
    sourceInfo: { ...project.sourceInfo, scope: "user" },
  },
];

function createFixture() {
  const sent: string[] = [];
  const fixture = createSettingsFixture((text) => sent.push(text));
  const requests: Array<ReturnType<typeof Promise.withResolvers<AgentCommand[]>>> = [];
  const session = new ChatSession({
    workspace: { name: "fixture", path: "/workspace" },
    initialTarget: { kind: "file", path: "/sessions/a.jsonl" },
    openPort: () => ({
      open(onEvent) {
        const connection = fixture.port.open(onEvent);
        return {
          ...connection,
          listCommands() {
            const request = Promise.withResolvers<AgentCommand[]>();
            requests.push(request);
            return request.promise;
          },
        };
      },
    }),
    remember: () => {},
  });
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
  const bind = () => {
    const messages: HostToWebview[] = [];
    const binding = host.bind((message) => messages.push(message));
    return {
      binding,
      messages,
      search(requestId: string, query: string, sessionId = "session-a") {
        binding.receive({ type: "search_commands", requestId, query, sessionId });
      },
    };
  };
  const connect = async () => {
    const ready = session.connect();
    const connection = fixture.connections.at(-1)!;
    connection.resolveState();
    await flushIo();
    connection.resolveEntries();
    await ready;
    const discovery = requests.pop()!;
    discovery.resolve(commands);
    await flushIo();
    return connection;
  };
  return { session, bind, connect, requests, sent };
}

test("COMMAND-01 查找当前扩展命令，用名称和描述筛选并只回发起页面", async () => {
  const fixture = createFixture();
  await fixture.connect();
  const a = fixture.bind();
  const b = fixture.bind();
  try {
    a.search("description", "uTf-8");
    expect(fixture.session.getSnapshot().status.phase).toBe("idle");
    fixture.requests[0]?.resolve(commands);
    await flushIo();
    const expected = { name: project.name, description: project.description, scope: "项目" };
    expect(a.messages, "宿主应交付筛选后的扩展命令").toEqual([
      {
        type: "command_search_result",
        requestId: "description",
        sessionId: "session-a",
        items: [expected],
      },
    ]);
    a.search("name", "VerIFY");
    fixture.requests[1]!.resolve(commands);
    a.search("none", "不存在");
    fixture.requests[2]!.resolve(commands);
    await flushIo();
    expect(a.messages.slice(1)).toEqual([
      {
        type: "command_search_result",
        requestId: "name",
        sessionId: "session-a",
        items: [expected],
      },
      { type: "command_search_result", requestId: "none", sessionId: "session-a", items: [] },
    ]);
    a.search("all", "");
    fixture.requests[3]!.resolve(commands);
    a.search("invalid", "两个 词");
    expect(fixture.requests).toHaveLength(4);
    a.search("failed", "fixture");
    fixture.requests[4]!.reject(new Error("RPC connection lost"));
    await flushIo();
    expect(a.messages.slice(3)).toEqual([
      {
        type: "command_search_result",
        requestId: "all",
        sessionId: "session-a",
        items: [expected, { name: "user-help", scope: "用户" }],
      },
      {
        type: "command_search_result",
        requestId: "failed",
        sessionId: "session-a",
        error: "无法读取 Pi 命令。",
      },
    ]);
    expect(b.messages).toEqual([]);
    expect(fixture.sent).toEqual([]);
    expect(fixture.session.getSnapshot().entries).toEqual([]);
  } finally {
    a.binding.dispose();
    b.binding.dispose();
    fixture.session.dispose();
  }
});

test("COMMAND-02 旧会话的响应不交付候选，解绑后不回发页面", async () => {
  const fixture = createFixture();
  const connection = await fixture.connect();
  const a = fixture.bind();
  const b = fixture.bind();
  try {
    a.search("foreign-session", "", "session-elsewhere");
    expect(fixture.requests).toHaveLength(0);
    a.search("old", "fixture");
    expect(fixture.requests, "当前会话应接收命令查询").toHaveLength(1);
    connection.emit({ type: "state", state: { ...connection.state(), sessionId: "session-b" } });
    fixture.requests[0]!.resolve(commands);
    await flushIo();
    expect(a.messages).toEqual([]);
    b.search("new", "fixture", "session-b");
    b.binding.dispose();
    fixture.requests[1]!.resolve(commands);
    await flushIo();
    expect(b.messages).toEqual([]);
  } finally {
    a.binding.dispose();
    b.binding.dispose();
    fixture.session.dispose();
  }
});
