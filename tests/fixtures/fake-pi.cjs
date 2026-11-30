// 假 Pi CLI：集成测试通过真实管道控制响应和退出时序。
const { createInterface } = require("node:readline");
const { appendFileSync, existsSync, readFileSync } = require("node:fs");
const { basename } = require("node:path");

const models = [
  { provider: "test", id: "local", input: ["text"] },
  { provider: "test", id: "thinking", input: ["text", "image"], reasoning: true },
];
let model = models[0];
let thinkingLevel = "off";
const line = (value) => JSON.stringify(value) + "\n";
const event = (type, fields = {}) => ({ type, ...fields });
let held;
let active = false;
let sessionId = "fixture-session";
let sessionFile = `${process.cwd()}/fixture-session.jsonl`;
let sessionName;
let newSessions = 0;
const queue = { steering: [], followUp: [] };

// 轮询等待标记文件。用 watch 会在检查与注册之间漏掉已经写入的文件，导致永久挂起。
async function waitForFile(name) {
  while (!existsSync(name)) await new Promise((resolve) => setTimeout(resolve, 20));
}

function readJson(name) {
  try {
    return JSON.parse(readFileSync(name, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return undefined;
    throw error;
  }
}

function reply(command, data) {
  process.stdout.write(
    line({ id: command.id, type: "response", command: command.type, success: true, data }),
  );
}

function emit(type, fields) {
  process.stdout.write(line(event(type, fields)));
}

function emitQueue() {
  emit("queue_update", { steering: [...queue.steering], followUp: [...queue.followUp] });
}

function getState() {
  return {
    model,
    thinkingLevel,
    sessionId,
    isStreaming: active,
    isCompacting: false,
    messageCount: readJson("message-count") ?? 0,
    pendingMessageCount: queue.steering.length + queue.followUp.length,
    ...(sessionFile ? { sessionFile } : {}),
    ...(sessionName ? { sessionName } : {}),
  };
}

async function runBlockedStartup() {
  // 启动确认已写到 stdout，此时真实 Pi 还没有开始读取 stdin。
  emit("extension_ui_request", {
    id: "startup-confirm",
    method: "confirm",
    title: "AC-03 启动确认",
    message: "请确认后继续 Pi 启动",
  });
  process.stderr.write("fixture startup waiting for confirm\n");
  await waitForFile("releaseStartupExit");
}

async function run() {
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const commands = [];
  for await (const line of input) {
    commands.push(handle(JSON.parse(line)));
  }
  await Promise.all(commands);
}

async function handle(command) {
  appendFileSync("commands", `${command.type}\n`);
  switch (command.type) {
    case "get_state":
      reply(command, getState());
      break;
    case "get_entries":
      reply(command, readJson("entries.json") ?? { entries: [], leafId: null });
      break;
    case "get_available_models":
      reply(command, { models });
      break;
    case "set_model": {
      const selected = models.find(
        ({ provider, id }) => provider === command.provider && id === command.modelId,
      );
      if (!selected) {
        process.stdout.write(
          line({
            id: command.id,
            type: "response",
            command: command.type,
            success: false,
            error: "Model is not available",
          }),
        );
        break;
      }
      model = selected;
      thinkingLevel = model.id === "thinking" ? "medium" : "off";
      reply(command, model);
      break;
    }
    case "get_available_thinking_levels":
      reply(command, {
        levels: model.id === "thinking" ? ["off", "minimal", "low", "medium", "high"] : ["off"],
      });
      break;
    case "set_thinking_level":
      if (model.id !== "thinking" && command.level !== "off") {
        process.stdout.write(
          line({
            id: command.id,
            type: "response",
            command: command.type,
            success: false,
            error: "Thinking is not available for this model",
          }),
        );
        break;
      }
      thinkingLevel =
        model.id === "thinking"
          ? ["off", "minimal", "low", "medium", "high"].includes(command.level)
            ? command.level
            : "high"
          : "off";
      reply(command);
      break;
    case "switch_session": {
      if (existsSync("cancel-switch")) {
        reply(command, { cancelled: true });
        break;
      }
      sessionFile = command.sessionPath;
      sessionId = readJson("switch-session.json")?.sessionId ?? basename(sessionFile, ".jsonl");
      const settings = readJson("switch-session.json");
      if (settings?.model) model = settings.model;
      if (settings?.thinkingLevel) thinkingLevel = settings.thinkingLevel;
      reply(command, { cancelled: false });
      break;
    }
    case "set_session_name":
      if (!String(command.name ?? "").trim()) {
        process.stdout.write(
          line({
            id: command.id,
            type: "response",
            command: command.type,
            success: false,
            error: "Session name cannot be empty",
          }),
        );
        break;
      }
      sessionName = command.name.trim();
      reply(command);
      break;
    case "get_messages":
      held = command;
      break;
    case "get_last_assistant_text": {
      const response = line({
        id: command.id,
        type: "response",
        command: command.type,
        success: true,
        data: { text: "片段\u2028换行" },
      });
      const bytes = Buffer.from(line(event("agent_start")) + response);
      const split = bytes.indexOf(Buffer.from("片")) + 1;
      process.stdout.write(bytes.subarray(0, split));
      await new Promise((resolve) => setImmediate(resolve));
      process.stdout.write(bytes.subarray(split));
      reply(held, { messages: [] });
      break;
    }
    case "prompt":
      if (command.message === "reject") {
        process.stdout.write(
          line({
            id: command.id,
            type: "response",
            command: command.type,
            success: false,
            error: "fixture rejected prompt",
          }),
        );
        break;
      }
      if (command.message === "exit") {
        process.stderr.write("fixture exited", () => process.exit(7));
        return;
      }
      if (command.message === "delayed") {
        if (!existsSync("accept")) {
          emit("extension_ui_request", {
            id: "accept-gate",
            method: "notify",
            message: "waiting for accept",
          });
          await waitForFile("accept");
        }
      }
      appendFileSync("commands", "accepted\n");
      active = true;
      reply(command, { disposition: "started" });
      emit("agent_start");
      emit("message_update", { assistantMessageEvent: { type: "text_delta", delta: "片段" } });
      emit("agent_end", { messages: [], willRetry: true });
      if (command.message === "settle") {
        await waitForFile("settle");
        if (active) {
          active = false;
          emit("agent_settled", { aborted: false });
        }
      }
      break;
    case "steer":
    case "follow_up": {
      const key = command.type === "steer" ? "steering" : "followUp";
      queue[key].push(command.message);
      reply(command, { disposition: "queued" });
      emitQueue();
      break;
    }
    case "clear_queue": {
      const cleared = { steering: [...queue.steering], followUp: [...queue.followUp] };
      queue.steering = [];
      queue.followUp = [];
      reply(command, cleared);
      emitQueue();
      break;
    }
    case "abort":
      if (!active) throw new Error("abort arrived before prompt acceptance");
      active = false;
      emit("agent_settled", { aborted: true });
      reply(command);
      break;
    case "new_session":
      if (existsSync("cancel-new")) {
        reply(command, { cancelled: true });
        break;
      }
      newSessions += 1;
      sessionId = `fixture-session-${newSessions}`;
      sessionFile = `${process.cwd()}/${sessionId}.jsonl`;
      sessionName = undefined;
      reply(command, { cancelled: false });
      break;
  }
}

void (existsSync("blockStartup") ? runBlockedStartup() : run());
