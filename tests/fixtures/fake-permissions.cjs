// 假权限 Pi：发送模式就绪与工具确认，记录宿主发回的取消应答。
const { createInterface } = require("node:readline");
const { appendFileSync } = require("node:fs");
const send = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
const announced = process.env.PI_TEST_PERMISSION_STATUS;
if (announced !== "missing")
  send({
    type: "extension_ui_request",
    id: "mode",
    method: "setStatus",
    statusKey: "pi-vscode.tool-permissions.mode",
    statusText: announced,
  });
createInterface({ input: process.stdin }).on("line", (line) => {
  const command = JSON.parse(line);
  if (command.type === "extension_ui_response") {
    appendFileSync("answers.jsonl", `${line}\n`);
    return;
  }
  if (command.type === "prompt")
    send({
      type: "extension_ui_request",
      id: "approval",
      method: "confirm",
      title: "pi-vscode.tool-approval",
      message:
        command.message === "malformed"
          ? "{}"
          : JSON.stringify({ callId: "call", tool: "bash", input: '{"command":"pwd"}' }),
    });
  send({
    id: command.id,
    type: "response",
    command: command.type,
    success: true,
    data: command.type === "get_state" ? { sessionId: "session-a" } : { disposition: "started" },
  });
});
