// 假 Pi CLI：集成测试通过真实管道控制响应和退出时序。
const { createInterface } = require("node:readline");
const { appendFileSync, existsSync } = require("node:fs");

const state = { model: { provider: "test", id: "local" } };
const line = (value) => JSON.stringify(value) + "\n";
const event = (type, fields = {}) => ({ type, ...fields });
let held;
let active = false;

// 轮询等待标记文件。用 watch 会在检查与注册之间漏掉已经写入的文件，导致永久挂起。
async function waitForFile(name) {
  while (!existsSync(name)) await new Promise((resolve) => setTimeout(resolve, 20));
}

function reply(command, data) {
  process.stdout.write(
    line({ id: command.id, type: "response", command: command.type, success: true, data }),
  );
}

function emit(type, fields) {
  process.stdout.write(line(event(type, fields)));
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
      reply(command, state);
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
    case "abort":
      if (!active) throw new Error("abort arrived before prompt acceptance");
      active = false;
      emit("agent_settled", { aborted: true });
      reply(command);
      break;
    case "new_session":
      reply(command, { cancelled: false });
      break;
  }
}

void (existsSync("blockStartup") ? runBlockedStartup() : run());
