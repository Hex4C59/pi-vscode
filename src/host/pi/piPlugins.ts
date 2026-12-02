// Pi 插件管理客户端：串行调用 ESM worker，避免扩展宿主直接加载 Pi 的 ESM SDK。
import { getLanguage, t } from "../../shared/i18n";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import type { SidebarPluginScope, SidebarPluginsSnapshot } from "../../contracts/sidebar";
import type { PluginCatalog } from "../../session/pluginCatalog";
import { resolveNode } from "./piLauncher";

export type PiPluginWorkerOperation =
  | { type: "read" }
  | { type: "install"; source: string; scope: SidebarPluginScope }
  | { type: "remove"; source: string; scope: SidebarPluginScope }
  | { type: "update" };

export type PiPluginWorkerRequest = PiPluginWorkerOperation & {
  cwd: string;
  workspaceAvailable: boolean;
};

export type PiPluginRunner = (
  operation: PiPluginWorkerOperation,
) => Promise<SidebarPluginsSnapshot>;

type PiPluginsOptions = {
  run: PiPluginRunner;
  workspaceAvailable: boolean;
};

const maxWorkerOutputBytes = 1024 * 1024;

/** 串行执行 Pi 包管理操作，并返回设置页可直接渲染的清单。 */
export class PiPlugins implements PluginCatalog {
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly options: PiPluginsOptions) {}

  /** 返回当前用户级和项目级插件包。 */
  read(): Promise<SidebarPluginsSnapshot> {
    return this.enqueue(() => this.options.run({ type: "read" }));
  }

  /** 安装并持久化一个用户级或项目级插件包。 */
  install(source: string, scope: SidebarPluginScope): Promise<SidebarPluginsSnapshot> {
    return this.enqueue(() => {
      this.assertScopeAvailable(scope);
      return this.options.run({ type: "install", source, scope });
    });
  }

  /** 从指定作用域移除插件包并返回更新后的清单。 */
  remove(source: string, scope: SidebarPluginScope): Promise<SidebarPluginsSnapshot> {
    return this.enqueue(() => {
      this.assertScopeAvailable(scope);
      return this.options.run({ type: "remove", source, scope });
    });
  }

  /** 更新所有已配置插件包并返回当前清单。 */
  update(): Promise<SidebarPluginsSnapshot> {
    return this.enqueue(() => this.options.run({ type: "update" }));
  }

  private assertScopeAvailable(scope: SidebarPluginScope) {
    if (scope === "project" && !this.options.workspaceAvailable)
      throw new Error(t("请先打开工作区，再管理当前项目的 Pi 插件。"));
  }

  private enqueue<T>(run: () => Promise<T>): Promise<T> {
    const result = this.queue.then(run, run);
    this.queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
}

function runWorker(
  nodePath: string,
  workerPath: string,
  request: PiPluginWorkerRequest,
): Promise<SidebarPluginsSnapshot> {
  return new Promise((resolveResult, reject) => {
    const child = spawn(nodePath, [workerPath, JSON.stringify(request)], {
      cwd: request.cwd,
      env: { ...process.env, PI_VSCODE_LANGUAGE: getLanguage() },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let outputBytes = 0;
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(error);
    };
    child.stdout.on("data", (chunk: Buffer) => {
      outputBytes += chunk.length;
      if (outputBytes > maxWorkerOutputBytes) {
        fail(new Error(t("Pi 插件管理返回的数据过大。")));
        return;
      }
      stdout.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
    child.on("error", (error) => fail(new Error(t("无法启动 Pi 插件管理：{0}", error.message))));
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      const errorText = Buffer.concat(stderr).toString("utf8").trim();
      if (code !== 0) {
        reject(new Error(errorText || t("Pi 插件管理进程退出，状态码 {0}。", String(code))));
        return;
      }
      try {
        const response = JSON.parse(Buffer.concat(stdout).toString("utf8")) as
          { ok: true; plugins: SidebarPluginsSnapshot } | { ok: false; error: string };
        if (!response.ok) {
          reject(new Error(response.error));
          return;
        }
        resolveResult(response.plugins);
      } catch (error) {
        reject(
          new Error(
            t(
              "无法解析 Pi 插件管理结果：{0}",
              error instanceof Error ? error.message : String(error),
            ),
          ),
        );
      }
    });
  });
}

/** 为当前 VS Code 工作区创建使用真实 Pi 设置目录的插件服务。 */
export function createPiPlugins(extensionPath: string, workspace: string | undefined): PiPlugins {
  const cwd = workspace ?? process.cwd();
  const workspaceAvailable = Boolean(workspace);
  const nodePath = resolveNode(process.env);
  const workerPath = resolve(extensionPath, "out", "piPluginsWorker.mjs");
  return new PiPlugins({
    workspaceAvailable,
    run: (operation) => runWorker(nodePath, workerPath, { ...operation, cwd, workspaceAvailable }),
  });
}
