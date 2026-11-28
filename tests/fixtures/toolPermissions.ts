// 权限测试夹具：用当前工具目录、可回答的 RPC 确认和真实扩展工厂驱动工具调用。
import { resolve } from "node:path";
import type {
  ExtensionAPI,
  ExtensionContext,
  ExtensionEvent,
  ExtensionToolContext,
  ExtensionUIDialogOptions,
  ToolCallEvent,
  ToolCallEventResult,
  ToolDefinition,
  ToolInfo,
} from "@earendil-works/pi-coding-agent";
import toolPermissions from "../../src/host/pi/toolPermissions";

export type PermissionMode = "read_only" | "confirm" | "auto";
type Hook = (event: ExtensionEvent, ctx: ExtensionContext) => unknown;
type ExecutableTool = Pick<
  ToolDefinition,
  "name" | "description" | "parameters" | "annotations" | "exposure" | "execute"
>;

export interface Confirmation {
  title: string;
  message: string;
  signal: AbortSignal | undefined;
  settled: boolean;
  cancelled: boolean;
  answer(value: boolean): void;
}

export type CallOutcome =
  { kind: "executed"; value: unknown } | { kind: "blocked" } | { kind: "failed"; error: unknown };

export interface Invocation {
  settled: boolean;
  decision?: ToolCallEventResult | void;
  outcome?: CallOutcome;
  finished: Promise<CallOutcome>;
}

const extensionSource: ToolInfo["sourceInfo"] = {
  path: resolve("src/host/pi/toolPermissions.ts"),
  source: "local",
  scope: "temporary",
  origin: "top-level",
};

/** 来源和只读提示由用例指定，不根据工具名称推断权限。 */
export function permissionTool(
  name: string,
  source: string,
  annotations?: ToolInfo["annotations"],
): ToolInfo {
  return {
    name,
    description: `Fixture tool ${name}`,
    parameters: { type: "object", additionalProperties: true },
    exposure: "direct",
    sourceInfo: {
      path: source === "builtin" ? `builtin:${name}` : resolve(`third-party/${name}.ts`),
      source,
      scope: "temporary",
      origin: "top-level",
    },
    ...(annotations ? { annotations } : {}),
  };
}

/** 只模拟 Pi 的钩子派发和 UI 等待，所有权限决策都来自真实 default 工厂。 */
export async function createToolPermissionsFixture(options: {
  mode?: PermissionMode;
  tools: ToolInfo[];
  cwd?: string;
  nativeTools?: ExecutableTool[];
}) {
  const previousMode = process.env.PI_VSCODE_PERMISSION_MODE;
  if (options.mode === undefined) delete process.env.PI_VSCODE_PERMISSION_MODE;
  else process.env.PI_VSCODE_PERMISSION_MODE = options.mode;

  const catalog = new Map(options.tools.map((tool) => [tool.name, tool]));
  const definitions = new Map(options.nativeTools?.map((tool) => [tool.name, tool]));
  const registrations: ToolDefinition[] = [];
  const hooks = new Map<string, Hook[]>();
  const confirmations: Confirmation[] = [];
  const effects: ToolCallEvent[] = [];
  const invocations: Invocation[] = [];
  const controller = new AbortController();
  let toolReads = 0;
  let activeTools = options.tools.map(({ name }) => name);

  function confirm(title: string, message: string, opts?: ExtensionUIDialogOptions) {
    if (opts?.signal?.aborted) return Promise.resolve(false);
    return new Promise<boolean>((resolveAnswer) => {
      const request: Confirmation = {
        title,
        message,
        signal: opts?.signal,
        settled: false,
        cancelled: false,
        answer(value) {
          if (request.settled) return;
          request.settled = true;
          opts?.signal?.removeEventListener("abort", onAbort);
          resolveAnswer(value);
        },
      };
      function onAbort() {
        request.cancelled = true;
        request.answer(false);
      }
      opts?.signal?.addEventListener("abort", onAbort, { once: true });
      confirmations.push(request);
    });
  }

  const context = {
    mode: "rpc",
    hasUI: true,
    cwd: options.cwd ?? process.cwd(),
    signal: controller.signal,
    isIdle: () => false,
    ui: { confirm, setStatus: () => {} },
  } as unknown as ExtensionToolContext;
  const pi = {
    on(event: string, handler: Hook) {
      const handlers = hooks.get(event) ?? [];
      handlers.push(handler);
      hooks.set(event, handlers);
      return () => handlers.splice(handlers.indexOf(handler), 1);
    },
    getAllTools() {
      toolReads++;
      return [...catalog.values()].map((tool) => ({ ...tool }));
    },
    getActiveTools: () => [...activeTools],
    setActiveTools: (names: string[]) => {
      activeTools = [...names];
    },
    registerTool(tool: ToolDefinition) {
      registrations.push(tool);
      definitions.set(tool.name, tool);
      catalog.set(tool.name, {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
        annotations: tool.annotations,
        exposure: tool.exposure ?? "direct",
        sourceInfo: extensionSource,
      });
    },
  } as unknown as ExtensionAPI;

  async function emit(event: ExtensionEvent) {
    let result: ToolCallEventResult | void = undefined;
    for (const handler of [...(hooks.get(event.type) ?? [])]) {
      const next = (await handler(event, context)) as ToolCallEventResult | void;
      if (next) {
        result = next;
        if (next.block) return next;
      }
    }
    return result;
  }

  toolPermissions(pi);
  await emit({ type: "session_start", reason: "startup" });

  return {
    confirmations,
    effects,
    registrations,
    controller,
    get toolReads() {
      return toolReads;
    },
    tool(name: string) {
      return catalog.get(name);
    },
    replaceTool(tool: ToolInfo) {
      catalog.set(tool.name, tool);
      definitions.delete(tool.name);
    },
    begin(event: ToolCallEvent): Invocation {
      const invocation: Invocation = {
        settled: false,
        finished: Promise.resolve({ kind: "blocked" }),
      };
      async function execute(): Promise<CallOutcome> {
        invocation.decision = await emit(event);
        if (invocation.decision?.block) return { kind: "blocked" };
        // 不在夹具里检查 signal，否则会掩盖权限钩子漏掉取消的缺陷。
        effects.push(structuredClone(event));
        const definition = definitions.get(event.toolName);
        const value = definition
          ? await definition.execute(
              event.toolCallId,
              event.input,
              controller.signal,
              undefined,
              context,
            )
          : { content: [{ type: "text", text: "fixture executed" }], details: {} };
        return { kind: "executed", value };
      }
      invocation.finished = execute().then(
        (outcome) => {
          invocation.settled = true;
          invocation.outcome = outcome;
          return outcome;
        },
        (error: unknown) => {
          const outcome: CallOutcome = { kind: "failed", error };
          invocation.settled = true;
          invocation.outcome = outcome;
          return outcome;
        },
      );
      invocations.push(invocation);
      return invocation;
    },
    async dispose() {
      controller.abort();
      for (const request of confirmations) request.answer(false);
      await Promise.all(invocations.map(({ finished }) => finished));
      if (previousMode === undefined) delete process.env.PI_VSCODE_PERMISSION_MODE;
      else process.env.PI_VSCODE_PERMISSION_MODE = previousMode;
    },
  };
}
