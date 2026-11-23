// 集成测试：用真实随包 Pi 加载对话框扩展，核对重复答复只送回一帧。
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { createPiAgent } from "../../src/host/pi/piAgent";
import { resolvePiCli } from "../../src/host/pi/piLauncher";
import { ChatSession, type SessionUpdate } from "../../src/session/chatSession";
import { dialogAnswer, dialogCommand, dialogResult } from "../fixtures/pi-extension-rpc/dialogs";

const cli = resolvePiCli(process.cwd());
const tap = resolve("tests/fixtures/pi-extension-rpc/rpcTap.cjs");
const tapEnv = "PI_E2E_RPC_TAP";
const methods = ["select", "confirm", "input", "editor"] as const;

type Method = (typeof methods)[number];
type Answer = { type: "extension_ui_response"; id: string; raw: string };

/** 管道转发写下的记录：进程、送进 Pi 的界面应答帧和退出。 */
type TapRecord =
  | { type: "spawn"; pid: number }
  | Answer
  | { type: "exit"; code: number | null; signal: string | null };

/** 期望送进 Pi 的应答字段：确认用 confirmed，其余用 value。 */
function expectedResponse(method: Method, value: string | boolean) {
  return method === "confirm" ? { confirmed: value } : { value };
}

test("AC-02 四种提示重复提交同一答复只送一帧", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-dialogs-"));
  const cwd = join(root, "workspace");
  const agentDir = join(root, "agent");
  const record = join(root, "tap.jsonl");
  await mkdir(join(cwd, ".pi", "extensions"), { recursive: true });
  await mkdir(agentDir, { recursive: true });
  await Promise.all([
    copyFile(
      "tests/fixtures/pi-extension-rpc/dialogs.ts",
      join(cwd, ".pi", "extensions", "dialogs.ts"),
    ),
    // 独立配置里一律信任本项目，项目扩展才会被加载。
    writeFile(join(agentDir, "settings.json"), JSON.stringify({ defaultProjectTrust: "always" })),
    writeFile(record, ""),
  ]);

  const messages: SessionUpdate[] = [];
  const port = createPiAgent({
    nodePath: process.execPath,
    args: [tap, cli, "--mode", "rpc", "--continue"],
    cwd,
    env: { ...process.env, PI_CODING_AGENT_DIR: agentDir, [tapEnv]: record },
  });
  const agent = new ChatSession({
    workspace: { name: "fixture", path: cwd },
    initialTarget: { kind: "continue" },
    openPort: () => port,
    remember: () => {},
  });
  agent.subscribe((message) => messages.push(structuredClone(message)));
  const status = () => {
    const last = messages.findLast(
      (message) => message.type === "status" || message.type === "snapshot",
    );
    return "status" in last! ? last!.status : undefined;
  };
  const notices = () =>
    messages.flatMap((message) =>
      message.type === "entry" && message.entry.kind === "notice" ? [message.entry.text] : [],
    );
  const answers = async () =>
    (await readFile(record, "utf8"))
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as TapRecord)
      .flatMap((entry) => (entry.type === "extension_ui_response" ? [entry] : []));

  const answered: Array<{ method: Method; id: string; value: string | boolean }> = [];

  try {
    await agent.connect();
    expect(status()?.phase).toBe("idle");

    for (const method of methods) {
      const result = dialogResult(method, dialogAnswer[method]);
      const before = (await answers()).length;

      // 命令要等答复才返回，这里只等提示出现，先不结算提问。
      const prompting = agent.submitPrompt(`/${dialogCommand[method]}`);
      await expect.poll(() => status()?.dialog, { timeout: 20_000 }).toMatchObject({ method });

      const dialog = status()?.dialog;
      expect(dialog, `${method} 应先有一个待答项`).toBeDefined();
      // 命令还没拿到答复，预设结果和提问结算都不该出现。
      expect(notices()).not.toContain(result);
      expect(messages.filter((message) => message.type === "prompt_result")).toHaveLength(0);

      agent.answerDialog(dialog!.id, dialogAnswer[method]);
      agent.answerDialog(dialog!.id, dialogAnswer[method]);
      await prompting;

      await expect.poll(notices, { timeout: 20_000 }).toContain(result);
      expect(notices().filter((text) => text === result)).toEqual([result]);
      expect(status()?.dialog).toBeUndefined();
      expect(messages.filter((message) => message.type === "prompt_result")).toEqual([
        { type: "prompt_result", accepted: true },
      ]);
      expect(status()?.phase).toBe("idle");

      const sent = (await answers()).slice(before);
      expect(sent.map((answer) => answer.id)).toEqual([dialog!.id]);
      expect(JSON.parse(sent[0].raw)).toEqual({
        type: "extension_ui_response",
        id: dialog!.id,
        ...expectedResponse(method, dialogAnswer[method]),
      });
      answered.push({ method, id: dialog!.id, value: dialogAnswer[method] });
      messages.length = 0;
    }
  } finally {
    // 等 Pi 退出后管道转发写完最后一条记录，再复核全程帧数，避免漏掉迟到的重复应答。
    agent.dispose();
    await agent.waitForExit();
  }

  try {
    const all = await answers();
    expect(all.map((answer) => answer.id)).toEqual(answered.map(({ id }) => id));
    expect(all.map((answer) => JSON.parse(answer.raw))).toEqual(
      answered.map(({ id, method, value }) => ({
        type: "extension_ui_response",
        id,
        ...expectedResponse(method, value),
      })),
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 180_000);
