// CDP：连接测试编辑器，读取页面状态并发送键盘与鼠标输入。
import { setTimeout as delay } from "node:timers/promises";

export async function until<T>(
  label: string,
  read: () => T | Promise<T>,
  timeout = 10_000,
): Promise<NonNullable<T>> {
  let error: unknown;
  for (const deadline = Date.now() + timeout; Date.now() < deadline;) {
    try {
      const value = await read();
      if (value) return value;
    } catch (cause) {
      error = cause;
    }
    await delay(100);
  }
  throw new Error(`等待超时 ${label}`, { cause: error });
}

type Reply = { id: number; result?: unknown; error?: { message: string } };
export type Target = { targetId: string; type: string; url: string };

/** 按请求 ID 接收命令结果，保留浏览器产生的诊断事件。 */
export class Cdp {
  private nextId = 0;
  private readonly pending = new Map<number, (reply: Reply) => void>();
  readonly diagnostics: unknown[] = [];

  constructor(private readonly socket: WebSocket) {
    socket.addEventListener("message", ({ data }) => {
      const message = JSON.parse(String(data));
      if (message.id) this.pending.get(message.id)?.(message);
      else if (
        ["Runtime.exceptionThrown", "Runtime.consoleAPICalled", "Log.entryAdded"].includes(
          message.method,
        )
      ) {
        if (this.diagnostics.length === 100) this.diagnostics.shift();
        this.diagnostics.push(message);
      }
    });
    socket.addEventListener("close", () => {
      for (const [id, complete] of this.pending)
        complete({ id, error: { message: "CDP 连接已关闭" } });
    });
  }

  /** 向指定编辑器页面或浏览器发送一条 CDP 命令。 */
  command<T = unknown>(method: string, params: object = {}, sessionId?: string): Promise<T> {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP 命令超时 ${method}`));
      }, 3_000);
      this.pending.set(id, (reply) => {
        clearTimeout(timer);
        this.pending.delete(id);
        if (reply.error) reject(new Error(`${method} ${reply.error.message}`));
        else resolve(reply.result as T);
      });
      try {
        this.socket.send(JSON.stringify({ id, method, params, sessionId }));
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  /** 读取页面状态；用户操作走 Input 域。 */
  async read<T>(session: string, expression: string): Promise<T> {
    const reply = await this.command<{ result: { value: T }; exceptionDetails?: { text: string } }>(
      "Runtime.evaluate",
      { expression, returnByValue: true, awaitPromise: true },
      session,
    );
    if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.text);
    return reply.result.value;
  }

  /** 连接一个真实页面或 Webview，并开始收集控制台。 */
  async attach(label: string, predicate: (target: Target) => boolean) {
    const target = await until(label, async () =>
      (await this.command<{ targetInfos: Target[] }>("Target.getTargets")).targetInfos.find(
        predicate,
      ),
    );
    const { sessionId } = await this.command<{ sessionId: string }>("Target.attachToTarget", {
      targetId: target.targetId,
      flatten: true,
    });
    await this.command("Runtime.enable", {}, sessionId);
    return { sessionId, targetId: target.targetId };
  }

  close() {
    this.socket.close();
  }
}

export async function connectCdp(url: string) {
  const socket = new WebSocket(url);
  try {
    await until(
      "连接编辑器调试端口",
      () => {
        if (socket.readyState === WebSocket.OPEN) return true;
        return false;
      },
      4_000,
    );
    return new Cdp(socket);
  } catch (error) {
    socket.close();
    throw error;
  }
}
