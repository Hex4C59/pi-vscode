// 可控会话端口：让测试逐个结算连接、提问和设置操作。
import type {
  AgentConnection,
  AgentEvent,
  AgentPort,
  AgentState,
} from "../../src/session/agentPort";

export interface SettingsState extends AgentState {
  thinkingLevel: string;
}

export interface SettingsConnection extends AgentConnection {
  listThinkingLevels(): Promise<string[]>;
  setThinkingLevel(level: string): Promise<void>;
}

export interface SettingsCandidates {
  sessionId: string;
  model?: { provider: string; id: string };
  models: Array<{ provider: string; id: string }>;
  thinkingLevels: string[];
}

export interface SettingsSession {
  getSnapshot(): { entries: unknown[]; status: SettingsState & { phase: string } };
  readSettings(): Promise<SettingsCandidates>;
  setModel(model: { provider: string; id: string }): Promise<SettingsCandidates>;
  setThinkingLevel(level: string): Promise<SettingsCandidates>;
  submitPrompt(text: string): Promise<boolean>;
}

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: Error) => void;
};

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (error: Error) => void = () => {};
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

/** 每个连接独立保存候选、确认值和待处理请求。 */
export function createSettingsFixture(onPrompt?: (text: string) => void) {
  const sessions = [
    {
      id: "session-a",
      path: "/sessions/a.jsonl",
      model: { provider: "fixture", id: "plain" },
      thinkingLevel: "off",
      levels: ["off"],
    },
    {
      id: "session-b",
      path: "/sessions/b.jsonl",
      model: { provider: "fixture", id: "reasoning" },
      thinkingLevel: "medium",
      levels: ["off", "low", "medium", "high"],
    },
  ];
  const models = sessions.map(({ model }) => model);
  const connections: Array<{
    emit: (event: AgentEvent) => void;
    state: () => SettingsState;
    calls: string[];
    finishSwitch: (path: string, cancelled: boolean) => void;
    resolveModel: (model: { provider: string; id: string }, error?: string) => void;
    resolveLevel: (level: string, error?: string) => void;
    resolveState: (state?: SettingsState) => void;
    resolveEntries: () => void;
    resolvePrompt: (accepted: boolean) => void;
  }> = [];

  const port: AgentPort = {
    open(onEvent) {
      const calls: string[] = [];
      const pendingStates: Deferred<SettingsState>[] = [];
      const pendingEntries: Array<{ resolve: (value: { entries: []; leafId: null }) => void }> = [];
      const pendingPrompts: Array<{
        resolve: (value: "handled" | "started") => void;
      }> = [];
      const pendingSwitches: Array<{
        path: string;
        resolve: (value: { cancelled: boolean }) => void;
      }> = [];
      const pendingModels: Array<{
        model: { provider: string; id: string };
        resolve: (value: { provider: string; id: string }) => void;
        reject: (error: Error) => void;
      }> = [];
      const pendingLevels: Array<{
        level: string;
        resolve: () => void;
        reject: (error: Error) => void;
      }> = [];
      let current = {
        ...sessions[0]!,
        model: { ...sessions[0]!.model },
        levels: [...sessions[0]!.levels],
      };
      const state = (): SettingsState => ({
        model: { ...current.model },
        thinkingLevel: current.thinkingLevel,
        sessionId: current.id,
        sessionFile: current.path,
      });
      const connection: SettingsConnection = {
        getState() {
          calls.push("get_state");
          const pending = deferred<SettingsState>();
          pendingStates.push(pending);
          return pending.promise;
        },
        getEntries() {
          calls.push("get_entries");
          return new Promise((resolve) => pendingEntries.push({ resolve }));
        },
        switchSession(path) {
          calls.push("switch_session");
          return new Promise((resolve) => pendingSwitches.push({ path, resolve }));
        },
        setSessionName() {
          calls.push("set_session_name");
          return Promise.resolve();
        },
        listCommands() {
          calls.push("get_commands");
          return Promise.resolve([]);
        },
        submitPrompt(text) {
          calls.push("prompt");
          onPrompt?.(text);
          return new Promise((resolve) => pendingPrompts.push({ resolve }));
        },
        steer: () => Promise.resolve("queued" as const),
        followUp: () => Promise.resolve("queued" as const),
        clearQueue: () => Promise.resolve({ steering: [], followUp: [] }),
        stop() {
          calls.push("abort");
          return Promise.resolve();
        },
        newSession() {
          calls.push("new_session");
          return Promise.resolve({ cancelled: false });
        },
        listModels() {
          calls.push("list_models");
          return Promise.resolve(models.map((model) => ({ ...model })));
        },
        setModel(model) {
          calls.push("set_model");
          return new Promise((resolve, reject) => pendingModels.push({ model, resolve, reject }));
        },
        listThinkingLevels() {
          calls.push("list_thinking_levels");
          return Promise.resolve([...current.levels]);
        },
        setThinkingLevel(level) {
          calls.push("set_thinking_level");
          return new Promise((resolve, reject) => pendingLevels.push({ level, resolve, reject }));
        },
        answerDialog() {},
        dispose() {
          calls.push("dispose");
          return Promise.resolve();
        },
      };
      connections.push({
        emit(event) {
          // 会话状态事件也会改变夹具的当前身份，后续 getState 才能一致。
          if (event.type === "state") {
            const next = event.state;
            const known = sessions.find((item) => item.id === next.sessionId);
            current = {
              ...(known ?? current),
              id: next.sessionId,
              path: next.sessionFile ?? current.path,
              model: next.model ? { ...next.model } : current.model,
              thinkingLevel: next.thinkingLevel ?? current.thinkingLevel,
            };
          }
          onEvent(event);
        },
        state,
        calls,
        finishSwitch(path, cancelled) {
          const index = pendingSwitches.findIndex((request) => request.path === path);
          if (index === -1) throw new Error(`没有待处理的切换请求 ${path}`);
          const [request] = pendingSwitches.splice(index, 1);
          if (!cancelled) {
            const target = sessions.find((item) => item.path === path);
            if (!target) throw new Error(`未知会话 ${path}`);
            current = {
              ...target,
              model: { ...target.model },
              levels: [...target.levels],
            };
          }
          request.resolve({ cancelled });
        },
        resolveModel(model, error) {
          const request = pendingModels.shift();
          if (!request) throw new Error("没有待处理的模型请求");
          if (error) request.reject(new Error(error));
          else {
            const target = models.find((item) => item.id === model.id);
            if (!target) throw new Error(`未知模型 ${model.id}`);
            current.model = { ...target };
            current.levels = model.id === "reasoning" ? ["off", "low", "medium", "high"] : ["off"];
            // Pi 成功切换模型时可能调整当前档位。
            current.thinkingLevel = model.id === "reasoning" ? "high" : "off";
            request.resolve({ ...current.model });
          }
        },
        resolveLevel(level, error) {
          const request = pendingLevels.shift();
          if (!request) throw new Error("没有待处理的档位请求");
          if (error) request.reject(new Error(error));
          else {
            // 成功回执没有档位字段，测试让 Pi 自己确认一个值。
            current.thinkingLevel = current.levels.includes(level) ? level : "high";
            request.resolve();
          }
        },
        resolveState(next = state()) {
          const request = pendingStates.shift();
          if (!request) throw new Error("没有待处理的状态请求");
          request.resolve(next);
        },
        resolveEntries() {
          const request = pendingEntries.shift();
          if (!request) throw new Error("没有待处理的历史请求");
          request.resolve({ entries: [], leafId: null });
        },
        resolvePrompt(accepted) {
          const request = pendingPrompts.shift();
          if (!request) throw new Error("没有待处理的提问请求");
          request.resolve(accepted ? "handled" : "started");
        },
      });
      return connection;
    },
  };

  return { port, sessions, models, connections };
}
