// 受控子进程：让属性测试分别控制输入、输出和进程关闭。
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type {
  JsonAgentSessionEvent,
  RpcExtensionUIRequest,
  RpcResponse,
} from "@earendil-works/pi-coding-agent";

export function createRpcProcess() {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const child = Object.assign(new EventEmitter(), {
    stdin,
    stdout,
    stderr,
    exitCode: null as number | null,
    signalCode: null,
    kill: () => {
      close();
      return true;
    },
  });

  function close() {
    if (child.exitCode !== null) return;
    child.exitCode = 0;
    stdin.end();
    stdout.end();
    stderr.end();
    child.emit("close", 0, null);
  }

  return {
    child: child as unknown as ChildProcessWithoutNullStreams,
    stdout,
    send(record: JsonAgentSessionEvent | RpcResponse | RpcExtensionUIRequest) {
      stdout.write(Buffer.from(JSON.stringify(record) + "\n"));
    },
    close,
  };
}
