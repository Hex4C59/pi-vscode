// 桌面环境：为每条 E2E 启动独立工作区、Pi 配置与编辑器实例。
import { spawn, type ChildProcess } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { connectCdp, until, type Cdp } from "./cdp";
import { originalText, startFakeModel } from "../fixtures/fake-model-server";

const allowedEnv = [
  "PATH",
  "USER",
  "LOGNAME",
  "TMPDIR",
  "TMP",
  "TEMP",
  "DISPLAY",
  "WAYLAND_DISPLAY",
  "XAUTHORITY",
  "XDG_RUNTIME_DIR",
  "DBUS_SESSION_BUS_ADDRESS",
  "LANG",
  "LC_ALL",
  "SystemRoot",
  "WINDIR",
  "COMSPEC",
  "PATHEXT",
  "APPDATA",
  "LOCALAPPDATA",
  "USERPROFILE",
];

function launch(executable: string, args: string[], env: NodeJS.ProcessEnv) {
  const child = spawn(executable, args, {
    env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  let log = "";
  const append = (data: Buffer) => {
    log = (log + data.toString()).slice(-100_000);
  };
  child.stdout.on("data", append);
  child.stderr.on("data", append);
  const finished = new Promise<number | null>((resolve) => {
    child.once("error", (error) => {
      log += `\n${error.message}`;
    });
    child.once("close", resolve);
  });
  return { child, finished, log: () => log };
}

async function stop(child: ChildProcess, finished: Promise<unknown>) {
  if (child.exitCode === null && child.signalCode === null && child.pid) child.kill();
  const exited = await Promise.race([
    finished.then(() => true),
    delay(2_000, false, { ref: false }),
  ]);
  if (!exited) {
    child.kill("SIGKILL");
    await Promise.race([finished, delay(2_000, undefined, { ref: false })]);
  }
}

type DesktopOptions = {
  approvalFixture?: boolean;
  fixtureExtension?: string;
  workspace?: string;
  additionalFolders?: string[];
  env?: NodeJS.ProcessEnv;
  prepare?: (context: {
    workspace: string;
    agentDir: string;
    modelUrl: string;
  }) => void | Promise<void>;
};

/** 创建独立的桌面环境，可在启动前准备 fixture 或复用调用方的工作区。 */
export async function createDesktop(options: DesktopOptions = {}) {
  const executable = process.env.PI_E2E_EDITOR;
  if (!executable) throw new Error("请将 PI_E2E_EDITOR 设为桌面编辑器可执行文件的绝对路径");
  const cli = process.env.PI_E2E_CLI ?? "code";
  const root = await mkdtemp(join(tmpdir(), "pi-vscode-e2e-"));
  const workspace = options.workspace ?? join(root, "workspace");
  const additionalFolders = (options.additionalFolders ?? []).map((name) => join(root, name));
  const workspaceFile = join(root, "test.code-workspace");
  const profile = join(root, "profile");
  const agent = join(root, "agent");
  const extensions = join(root, "extensions");
  const vsix = process.env.PI_E2E_VSIX;
  const env: NodeJS.ProcessEnv = Object.fromEntries(
    allowedEnv.map((key) => [key, process.env[key]]),
  );
  Object.assign(env, options.env, {
    HOME: join(root, "home"),
    USERPROFILE: join(root, "home"),
    PI_CODING_AGENT_DIR: agent,
    XDG_CONFIG_HOME: join(root, "config"),
    XDG_CACHE_HOME: join(root, "cache"),
  });
  const model = await startFakeModel().catch(async (error) => {
    await rm(root, { recursive: true, force: true });
    throw error;
  });
  const common = [`--user-data-dir=${profile}`, `--extensions-dir=${extensions}`, "--locale=en-US"];
  const platform = process.env.PI_E2E_OZONE_PLATFORM;
  let installer: ReturnType<typeof launch> | undefined;
  let editor: ReturnType<typeof launch> | undefined;
  let cdp: Cdp | undefined;
  let page: string | undefined;
  let installedLog = "";

  // 窗口重载会换掉渲染页面的 CDP session，截图前重新解析当前工作台。
  async function currentPage() {
    if (!cdp) throw new Error("编辑器尚未启动");
    if (page) {
      try {
        await cdp.read(page, "1");
        return page;
      } catch {
        // 旧 session 已随窗口重载失效。
      }
    }
    const attached = await cdp.attach(
      "VS Code 工作台",
      (target) => target.type === "page" && target.url.includes("workbench"),
    );
    page = attached.sessionId;
    return page;
  }

  return {
    workspace,
    agentDir: agent,
    model,
    async start() {
      await Promise.all([
        mkdir(workspace, { recursive: true }),
        mkdir(join(profile, "User"), { recursive: true }),
        mkdir(agent),
        mkdir(join(root, "home")),
      ]);
      if (options.workspace === undefined) {
        await writeFile(join(workspace, "fixture.txt"), `${originalText}\n`);
      }
      if (additionalFolders.length) {
        await Promise.all(additionalFolders.map((folder) => mkdir(folder)));
        const folders = [workspace, ...additionalFolders].map((path) => ({ path }));
        await writeFile(workspaceFile, JSON.stringify({ folders }));
      }
      await Promise.all([
        writeFile(
          join(profile, "User", "settings.json"),
          JSON.stringify({
            "workbench.startupEditor": "none",
            "security.workspace.trust.enabled": false,
            "telemetry.telemetryLevel": "off",
            "update.mode": "none",
            "extensions.autoUpdate": false,
            "workbench.activityBar.location": "default",
            "window.restoreWindows": "none",
            // 无头环境通过工作台操作文件选择器。
            "files.simpleDialog.enable": true,
            // 预览用例需要在 1280 像素的测试窗口同时读到两侧文档。
            "diffEditor.useInlineViewWhenSpaceIsLimited": false,
            // 终端驱动需要读取实际渲染的文本行。
            "terminal.integrated.gpuAcceleration": "off",
          }),
        ),
        writeFile(
          join(agent, "settings.json"),
          JSON.stringify({
            defaultProvider: "e2e",
            defaultModel: "fixture",
            ...(options.approvalFixture && {
              extensions: [
                resolve("tests/fixtures/approvalPlugin.ts"),
                resolve("tests/fixtures/permissionsCommand.ts"),
              ],
            }),
          }),
        ),
        writeFile(
          join(agent, "models.json"),
          JSON.stringify({
            providers: {
              e2e: {
                baseUrl: model.url,
                api: "openai-completions",
                apiKey: "e2e-placeholder",
                models: [
                  { id: "fixture", cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
                ],
              },
            },
          }),
        ),
      ]);
      await options.prepare?.({ workspace, agentDir: agent, modelUrl: model.url });
      if (vsix) {
        const installArgs = [...common, "--install-extension", vsix, "--force"];
        // Windows 的 codium.cmd 不能直接 spawn，调用同一安装附带的 CLI 脚本。
        installer =
          process.platform === "win32" && cli.endsWith(".cmd")
            ? launch(
                executable,
                [join(dirname(executable), "resources/app/out/cli.js"), ...installArgs],
                { ...env, ELECTRON_RUN_AS_NODE: "1" },
              )
            : launch(cli, installArgs, env);
        const code = await Promise.race([
          installer.finished,
          delay(25_000, "timeout", { ref: false }),
        ]);
        installedLog = installer.log();
        if (code !== 0) throw new Error(`VSIX 安装失败 (${code})\n${installedLog}`);
      }
      const args = [
        ...common,
        "--skip-welcome",
        "--skip-release-notes",
        "--remote-debugging-address=127.0.0.1",
        "--remote-debugging-port=0",
      ];
      if (platform) args.push(`--ozone-platform=${platform}`);
      // 无头窗口需要留出足够宽的编辑区，才能在打开侧栏后选择文本。
      if (platform === "headless") args.push("--ozone-override-screen-size=1280,800");
      if (!vsix) args.push(`--extensionDevelopmentPath=${process.cwd()}`);
      if (options.fixtureExtension)
        args.push(`--extensionDevelopmentPath=${options.fixtureExtension}`);
      const target = additionalFolders.length ? workspaceFile : workspace;
      editor = launch(executable, [...args, target], env);
      const launched = editor;
      const url = await Promise.race([
        until(
          "编辑器开启 CDP",
          () => launched.log().match(/ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[^\s]+/)?.[0],
          20_000,
        ),
        launched.finished.then((code) => {
          throw new Error(`编辑器提前退出 (${code})\n${launched.log()}`);
        }),
      ]);
      cdp = await connectCdp(url);
      const workbench = await cdp.attach(
        "VS Code 工作台",
        (target) => target.type === "page" && target.url.includes("workbench"),
      );
      page = workbench.sessionId;
      return { cdp, page };
    },
    /** 截当前工作台画面，供人工核对侧栏和终端界面。 */
    async screenshot(
      directory: string,
      name: string,
      clip?: { x: number; y: number; width: number; height: number },
    ) {
      if (!cdp) throw new Error("编辑器尚未启动");
      await mkdir(directory, { recursive: true });
      const { data } = await cdp.command<{ data: string }>(
        "Page.captureScreenshot",
        {
          format: "png",
          fromSurface: true,
          clip: clip && { x: clip.x, y: clip.y, width: clip.width, height: clip.height, scale: 1 },
        },
        await currentPage(),
      );
      await writeFile(join(directory, name), Buffer.from(data, "base64"));
      return name;
    },
    async capture(directory: string) {
      const artifacts: string[] = [];
      await mkdir(directory, { recursive: true });
      const logs = [
        `安装输出\n${installedLog || installer?.log() || ""}`,
        `编辑器输出\n${editor?.log() ?? ""}`,
        `CDP 控制台\n${JSON.stringify(cdp?.diagnostics ?? [], null, 2)}`,
      ];
      const logRoot = join(profile, "logs");
      const files = await readdir(logRoot, { recursive: true }).catch(() => [] as string[]);
      for (const file of files.filter((name) =>
        /(?:exthost|renderer|window|main)\.log$/.test(name),
      )) {
        logs.push(`${file}\n${(await readFile(join(logRoot, file), "utf8")).slice(-20_000)}`);
      }
      await writeFile(join(directory, "desktop.log"), logs.join("\n\n"));
      artifacts.push("desktop.log");
      if (cdp) {
        try {
          const { data } = await cdp.command<{ data: string }>(
            "Page.captureScreenshot",
            { format: "png", fromSurface: true },
            await currentPage(),
          );
          await writeFile(join(directory, "failure.png"), Buffer.from(data, "base64"));
          artifacts.push("failure.png");
        } catch (error) {
          await writeFile(join(directory, "screenshot-error.txt"), String(error));
          artifacts.push("screenshot-error.txt");
        }
      }
      return artifacts;
    },
    async close() {
      try {
        if (editor && cdp) await cdp.command("Browser.close").catch(() => undefined);
        if (editor) await stop(editor.child, editor.finished);
        if (installer) await stop(installer.child, installer.finished);
      } finally {
        cdp?.close();
        await model.close();
        await rm(root, { recursive: true, force: true, maxRetries: 4 });
      }
    },
  };
}
