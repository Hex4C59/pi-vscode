// Pi 插件管理 worker：在 ESM 进程中调用 Pi SDK，并只向宿主输出一条 JSON 结果。
import { setLanguage, t } from "../../shared/i18n";
import { join, resolve } from "node:path";
import {
  DefaultPackageManager,
  getAgentDir,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import type { SidebarPluginScope, SidebarPluginsSnapshot } from "../../contracts/sidebar";
import type { PiPluginWorkerRequest } from "./piPlugins";

setLanguage(process.env.PI_VSCODE_LANGUAGE);

/** Pi 把本地来源按作用域目录保存，但移除时按当前项目解析，先还原成同一绝对路径。 */
function removalSource(source: string, scope: SidebarPluginScope, cwd: string, agentDir: string) {
  if (/^(?:npm|git|github|https?|ssh|builtin):/.test(source)) return source;
  const base = scope === "project" ? join(cwd, ".pi") : agentDir;
  return resolve(base, source);
}

function isRequest(value: unknown): value is PiPluginWorkerRequest {
  if (!value || typeof value !== "object") return false;
  const request = value as Partial<PiPluginWorkerRequest>;
  if (typeof request.cwd !== "string" || typeof request.workspaceAvailable !== "boolean")
    return false;
  if (request.type === "read" || request.type === "update") return true;
  return (
    (request.type === "install" || request.type === "remove") &&
    typeof request.source === "string" &&
    (request.scope === "user" || request.scope === "project")
  );
}

function throwSettingsErrors(settings: SettingsManager) {
  const errors = settings.drainErrors();
  if (!errors.length) return;
  throw new Error(
    errors
      .map(({ scope, error }) =>
        t("{0}设置：{1}", scope === "project" ? t("项目") : t("用户"), error.message),
      )
      .join("；"),
  );
}

async function run(request: PiPluginWorkerRequest): Promise<SidebarPluginsSnapshot> {
  const agentDir = getAgentDir();
  const settings = SettingsManager.create(request.cwd, agentDir, {
    projectTrusted: request.workspaceAvailable,
  });
  const manager = new DefaultPackageManager({
    cwd: request.cwd,
    agentDir,
    settingsManager: settings,
    commandOutput: "capture",
  });
  await settings.reload();
  throwSettingsErrors(settings);

  switch (request.type) {
    case "install":
      if (request.scope === "project" && !request.workspaceAvailable)
        throw new Error(t("请先打开工作区，再管理当前项目的 Pi 插件。"));
      await manager.installAndPersist(request.source, { local: request.scope === "project" });
      await settings.flush();
      throwSettingsErrors(settings);
      break;
    case "remove": {
      if (request.scope === "project" && !request.workspaceAvailable)
        throw new Error(t("请先打开工作区，再管理当前项目的 Pi 插件。"));
      const removed = await manager.removeAndPersist(
        removalSource(request.source, request.scope, request.cwd, agentDir),
        { local: request.scope === "project" },
      );
      if (!removed) throw new Error(t("未找到要移除的 Pi 插件：{0}", request.source));
      await settings.flush();
      throwSettingsErrors(settings);
      break;
    }
    case "update":
      await manager.update();
      break;
    case "read":
      break;
  }

  return {
    workspaceAvailable: request.workspaceAvailable,
    packages: manager.listConfiguredPackages().map((item) => ({ ...item })),
  };
}

async function main() {
  try {
    const parsed: unknown = JSON.parse(process.argv[2] ?? "");
    if (!isRequest(parsed)) throw new Error(t("Pi 插件管理请求无效。"));
    process.stdout.write(JSON.stringify({ ok: true, plugins: await run(parsed) }));
  } catch (error) {
    process.stdout.write(
      JSON.stringify({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      }),
    );
  }
}

void main();
