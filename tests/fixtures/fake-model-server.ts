// 本地模型：用预设的 SSE 响应驱动真实 Pi，记录可独立检查的请求与取消。
import { once } from "node:events";
import { createServer } from "node:http";
import { snippetPrompt, snippetReply } from "./codeBlockReply";
import { toolModel, toolName, toolPrompt, toolReplyText } from "./pi-extension-rpc/modelTool";

export const originalText = "hello from workspace";
export const editedText = "edited through Pi";
export const writtenText = "written through Pi";
export const finalText = "Pi verified";
export const slowText = "正在流式输出";
export const queuePromptText = "E2E 队列";
export const queueSteeringText = "E2E 插话内容";
export const queueFollowUpText = "E2E 追加内容";
export const queueReplyText = "队列已处理";

type ModelMessage = {
  role: string;
  content: string | Array<{ type: string; text?: string; image_url?: { url: string } }>;
};

// Pi 可以把一条用户消息送成字符串或多个文本块。
function textOf(message: ModelMessage) {
  return typeof message.content === "string"
    ? message.content
    : message.content
        .filter((part) => part.type === "text")
        .map((part) => part.text)
        .join("\n");
}

export async function startFakeModel() {
  let cancelled = 0;
  const queueReleases = new Set<() => void>();
  const requests: Array<{ role: string; text: string; images?: string[] }> = [];
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const { model, messages } = JSON.parse(raw) as { model: string; messages: ModelMessage[] };
    const last = messages.at(-1)!;
    const text = textOf(last);
    const images =
      typeof last.content === "string"
        ? []
        : last.content.flatMap(({ image_url }) => (image_url ? [image_url.url] : []));
    requests.push({ role: last.role, text, ...(images.length ? { images } : {}) });
    res.setHeader("content-type", "text/event-stream");
    const send = (delta: object, finish_reason: string | null = null) => {
      res.write(
        `data: ${JSON.stringify({ id: "chatcmpl-local", object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta, finish_reason }] })}\n\n`,
      );
    };
    send({ role: "assistant" });
    // 扩展模型的回合：第一步回工具调用，拿到工具结果后再回固定正文。
    if (model === toolModel) {
      const toolTurn = messages.some((message) => message.role === "tool");
      if (toolTurn) send({ content: toolReplyText });
      else {
        const args = { text: toolPrompt };
        send({
          tool_calls: [
            {
              index: 0,
              id: "call_fixture_tool",
              type: "function",
              function: { name: toolName, arguments: JSON.stringify(args) },
            },
          ],
        });
      }
      send({}, toolTurn ? "stop" : "tool_calls");
      res.end("data: [DONE]\n\n");
      return;
    }
    if (last.role === "user" && text === snippetPrompt) {
      const cut = snippetReply.indexOf("    return");
      send({ content: snippetReply.slice(0, cut) });
      send({ content: snippetReply.slice(cut) });
      send({}, "stop");
      res.end("data: [DONE]\n\n");
      return;
    }
    if (last.role === "user" && text.startsWith("E2E 文件链接 ")) {
      const screenshot = text.slice("E2E 文件链接 ".length).replaceAll("\\", "/");
      send({
        content: `[实际侧栏截图](<${screenshot}>) · [验证报告](results/report.json) · [外部网页](https://example.org)`,
      });
      send({}, "stop");
      res.end("data: [DONE]\n\n");
      return;
    }
    if (last.role === "user" && text.includes("E2E 慢速回复")) {
      send({ content: slowText });
      res.once("close", () => {
        if (!res.writableEnded) cancelled++;
      });
      return;
    }
    // 队列用例：先持续输出，结束后再由 Pi 投递排队中的插话。
    if (last.role === "user" && text.includes(queuePromptText)) {
      send({ content: slowText });
      // 先确认队列显示再结束输出，让测试不依赖机器的输入速度。
      const release = () => {
        queueReleases.delete(release);
        send({}, "stop");
        res.end("data: [DONE]\n\n");
      };
      queueReleases.add(release);
      res.once("close", () => {
        queueReleases.delete(release);
        if (!res.writableEnded) cancelled++;
      });
      return;
    }
    if (last.role === "user" && text.includes(queueSteeringText)) {
      send({ content: queueReplyText });
      send({}, "stop");
      res.end("data: [DONE]\n\n");
      return;
    }
    if (last.role === "user" && text.includes("E2E 权限 batch")) {
      send({
        tool_calls: [
          {
            index: 0,
            id: `batch_shell_${requests.length}`,
            type: "function",
            function: {
              name: "bash",
              arguments: JSON.stringify({ command: "printf 'batch executed' > batch-result.txt" }),
            },
          },
          {
            index: 1,
            id: `batch_extension_${requests.length}`,
            type: "function",
            function: { name: "fixture_permission_tool", arguments: "{}" },
          },
        ],
      });
      send({}, "tool_calls");
      res.end("data: [DONE]\n\n");
      return;
    }
    const edit = {
      name: "edit",
      args: { path: "fixture.txt", edits: [{ oldText: originalText, newText: editedText }] },
    };
    const write = {
      name: "write",
      args: {
        path: text.includes("覆盖") ? "fixture.txt" : "created/result.txt",
        content: `${writtenText}\n`,
      },
    };
    const permissionTool = text.includes("E2E 权限 bash")
      ? { name: "bash", args: { command: "printf 'command executed' > command-result.txt" } }
      : text.includes("E2E 权限 extension")
        ? { name: "fixture_permission_tool", args: {} }
        : text.includes("E2E 权限 nested")
          ? { name: "fixture_nested_tool", args: {} }
          : text.includes("E2E 权限 read")
            ? { name: "read", args: { path: "fixture.txt" } }
            : undefined;
    const fileTool =
      permissionTool ??
      (text.includes("E2E 修改文件") ? edit : text.includes("E2E 写入文件") ? write : undefined);
    if (last.role === "user" && fileTool && process.env.PI_E2E_INJECT_FAILURE !== "1") {
      send({
        tool_calls: [
          {
            index: 0,
            id: `call_${fileTool.name}_${requests.length}`,
            type: "function",
            function: { name: fileTool.name, arguments: JSON.stringify(fileTool.args) },
          },
        ],
      });
      send({}, "tool_calls");
    } else {
      const text = process.env.PI_E2E_INJECT_FAILURE === "1" ? "受控失败响应" : finalText;
      send({
        content: `**${text}**\n\n\`\`\`txt\n${editedText}\n\`\`\`\n\n![remote](https://example.invalid/pixel.png)`,
      });
      send({}, "stop");
    }
    res.end("data: [DONE]\n\n");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("本地模型未分配端口");
  return {
    url: `http://127.0.0.1:${address.port}/v1`,
    requests,
    get cancelled() {
      return cancelled;
    },
    releaseQueue() {
      for (const release of queueReleases) release();
    },
    async close() {
      const closed = new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      server.closeAllConnections();
      await closed;
    },
  };
}
