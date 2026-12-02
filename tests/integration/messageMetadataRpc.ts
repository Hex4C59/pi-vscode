// 消息元数据测试夹具：向真实 Pi 适配器交付可控的 JSONL 历史与事件。
import { spawn } from "node:child_process";
import type { RpcCommand } from "@earendil-works/pi-coding-agent";
import { vi } from "vitest";
import { createPiAgent } from "../../src/host/pi/piAgent";
import { ChatSession } from "../../src/session/chatSession";
import { createRpcProcess } from "../fixtures/rpcProcess";

vi.mock("node:child_process", { spy: true });

export interface SavedEntry {
  id: string;
  parentId: string | null;
  type: string;
  message?: object;
}

export function savedMessages(messages: object[]): SavedEntry[] {
  return messages.map((message, index) => ({
    id: String(index),
    parentId: index ? String(index - 1) : null,
    type: "message",
    message,
  }));
}

export async function openMetadataSession(
  entries: SavedEntry[] = [],
  leafId = entries.at(-1)?.id ?? null,
) {
  const rpc = createRpcProcess();
  vi.mocked(spawn).mockReturnValueOnce(rpc.child);
  const send = (frame: object) => rpc.stdout.write(`${JSON.stringify(frame)}\n`);
  const models = ["initial", "switched"].map((id) => ({
    id,
    provider: "fixture",
    input: ["text"],
  }));
  let model = models[0];
  rpc.child.stdin.on("data", (chunk: Buffer) => {
    const command = JSON.parse(chunk.toString()) as RpcCommand;
    let data: unknown;
    switch (command.type) {
      case "get_state":
        data = { sessionId: "metadata", model };
        break;
      case "get_commands":
        data = { commands: [] };
        break;
      case "get_entries":
        data = { entries, leafId };
        break;
      case "prompt":
        data = { disposition: command.message === "/handled" ? "handled" : "started" };
        break;
      case "steer":
      case "follow_up":
        data = { disposition: "queued" };
        break;
      case "clear_queue":
        data = { steering: [], followUp: ["取回"] };
        send({ type: "queue_update", steering: [], followUp: [] });
        break;
      case "abort":
        send({ type: "agent_settled", aborted: true });
        break;
      case "get_available_models":
        data = { models };
        break;
      case "set_model":
        model = models.find(({ id }) => id === command.modelId)!;
        data = model;
        break;
      case "get_available_thinking_levels":
        data = { levels: ["off"] };
        break;
      default:
        throw new Error(`用例未约定 RPC 命令 ${command.type}`);
    }
    send({ type: "response", command: command.type, id: command.id, success: true, data });
  });
  const session = new ChatSession({
    initialTarget: { kind: "continue" },
    openPort: () => createPiAgent({ nodePath: "fixture", args: [], cwd: ".", env: {} }),
    remember: () => {},
  });
  await session.connect();
  return {
    session,
    send,
    message(message: object) {
      send({ type: "message_start", message });
      send({ type: "message_end", message });
    },
    delta(text: string) {
      send({ type: "message_update", assistantMessageEvent: { type: "text_delta", delta: text } });
    },
    entries: () => session.getSnapshot().entries,
    close() {
      session.dispose();
      rpc.close();
    },
  };
}
