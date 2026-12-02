// Pi RPC：管理子进程、按请求 ID 和命令名接收响应，并持续读取事件。
import { t } from "../../shared/i18n";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import type { Readable } from "node:stream";
import type {
  JsonAgentSessionEvent,
  RpcCommand,
  RpcExtensionUIRequest,
  RpcExtensionUIResponse,
  RpcResponse,
} from "@earendil-works/pi-coding-agent";
import type { PiLaunch } from "./piLauncher";

export type PiEvent =
  | JsonAgentSessionEvent
  | RpcExtensionUIRequest
  | { type: "extension_error"; extensionPath: string; event?: string; error: string };
type RpcRecord = RpcResponse | PiEvent;
type Success = Extract<RpcResponse, { success: true }>;
type Reply<T extends RpcCommand["type"]> = Extract<Success, { command: T }>;
type Pending = { command: RpcCommand["type"]; settle: (reply: RpcResponse | Error) => void };

/** 用稳定的错误类别区分握手失败原因，界面语言可以随时切换。 */
export class RpcStartupError extends Error {
  constructor(
    readonly kind: "timeout" | "process_exit",
    message: string,
  ) {
    super(message);
  }
}

/** 跨块拼接 UTF-8，只用 LF 判断一条记录是否收齐。 */
export function readJsonLines(stream: Readable, onRecord: (record: RpcRecord) => void) {
  let buffer = "";
  stream.setEncoding("utf8").on("data", (chunk: string) => {
    buffer += chunk;
    let newline: number;
    // JSON 字符串里也会出现 Unicode 换行符。
    while ((newline = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      let record: RpcRecord;
      try {
        record = JSON.parse(line);
      } catch {
        continue;
      }
      onRecord(record);
    }
  });
}

/** 直接读取 Pi 的事件，才能感知进程退出并回应 Pi 扩展的弹窗。 */
export class PiRpc {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly pending = new Map<string, Pending>();
  private readonly exited: Promise<void>;
  private startupUiMethods: Set<RpcExtensionUIRequest["method"]> | undefined = new Set();
  private nextId = 0;
  private stderr = "";
  private closed?: Error;
  private closing = false;

  constructor(
    { nodePath, args, cwd, env }: PiLaunch,
    onEvent: (event: PiEvent) => void,
    onClose: (error: Error) => void,
  ) {
    this.child = spawn(nodePath, args, { cwd, env, windowsHide: true });
    this.child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      this.stderr = (this.stderr + chunk).slice(-3000);
    });
    readJsonLines(this.child.stdout, (record) => {
      if (record.type === "response") {
        const pending = record.id === undefined ? undefined : this.pending.get(record.id);
        if (pending?.command === record.command) pending.settle(record);
      } else {
        if (record.type === "extension_ui_request") this.startupUiMethods?.add(record.method);
        onEvent(record);
      }
    });

    const finish = (error: Error) => {
      if (this.closed) return;
      this.closed = error;
      for (const { settle } of this.pending.values()) settle(error);
      if (!this.closing) onClose(error);
    };
    this.child.once("error", (error) =>
      finish(new Error(t("无法启动 Pi，请检查 Node.js 是否在 PATH 中。{0}", error.message))),
    );
    this.child.stdin.on("error", (error) => {
      // 进程退出后 close 会带回 stderr，比管道断开的信息更有用。
      if (
        this.child.exitCode === null &&
        !this.closing &&
        (error as NodeJS.ErrnoException).code !== "EPIPE"
      ) {
        finish(error);
        this.dispose();
      }
    });
    this.exited = new Promise((resolve) => {
      // close 要等输出流关闭，诊断才能带上最后一段 stderr。
      this.child.once("close", (code, signal) => {
        resolve();
        finish(this.diagnostic("process_exit", t("Pi 进程退出（{0}）。", signal ?? code)));
      });
    });
  }

  /** 等到 Pi 回应对应的请求，或在超时、子进程退出时抛出错误。 */
  request<T extends RpcCommand["type"]>(
    command: Extract<RpcCommand, { type: T }>,
    timeout?: number,
  ): Promise<Reply<T>> {
    if (this.closed) return Promise.reject(this.closed);
    const id = String(++this.nextId);
    return new Promise((resolve, reject) => {
      const timer =
        timeout === undefined
          ? undefined
          : setTimeout(() => {
              this.pending
                .get(id)
                ?.settle(this.diagnostic("timeout", t("连接超时：等待 Pi 启动。")));
            }, timeout);
      this.pending.set(id, {
        command: command.type,
        settle: (reply) => {
          this.pending.delete(id);
          clearTimeout(timer);
          if (reply instanceof Error) reject(reply);
          else if (!reply.success) reject(new Error(reply.error));
          else {
            if (reply.command === "get_state") this.startupUiMethods = undefined;
            resolve(reply as Reply<T>);
          }
        },
      });
      this.child.stdin.write(JSON.stringify({ ...command, id }) + "\n", (error) => {
        if (error) this.pending.get(id)?.settle(error);
      });
    });
  }

  /** Pi 扩展的弹窗需要单独回应，不能走普通命令的请求队列。 */
  respond(response: RpcExtensionUIResponse) {
    if (!this.closed && !this.closing) this.child.stdin.write(JSON.stringify(response) + "\n");
  }

  /** 先让 Pi 清理会话，逾时再结束进程。 */
  dispose() {
    if (this.closing || this.child.exitCode !== null || this.child.signalCode !== null) return;
    this.closing = true;
    this.child.stdin.end();
    const timer = setTimeout(() => this.child.kill("SIGKILL"), 3000);
    timer.unref();
    this.child.once("close", () => clearTimeout(timer));
  }

  /** 等待 Pi 退出并关完输出流，以便下一次启动可以接手。 */
  waitForExit(): Promise<void> {
    return this.exited;
  }

  /** 握手失败时取结构化的现场信息，避免上层反解错误文本。 */
  startupDetails() {
    return { stderr: this.stderr.trim(), uiMethods: [...(this.startupUiMethods ?? [])] };
  }

  private diagnostic(kind: RpcStartupError["kind"], summary: string) {
    const methods = [...(this.startupUiMethods ?? [])].join("、");
    const ui = methods && t("握手期间收到扩展 UI 请求：{0}。", methods);
    return new RpcStartupError(kind, [summary, ui, this.stderr.trim()].filter(Boolean).join("\n"));
  }
}
