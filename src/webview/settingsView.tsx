// 设置页：管理 Pi 插件包，模型与推理档位继续由输入区调整。
import { useState, type FormEvent } from "react";
import type {
  SidebarPluginPackage,
  SidebarPluginScope,
  SidebarPluginsSnapshot,
} from "../contracts/sidebar";

export type SettingsViewProps = {
  plugins?: SidebarPluginsSnapshot;
  error?: string;
  loading: boolean;
  operation?: string;
  canApply?: boolean;
  pending?: boolean;
  commands?: string[];
  onApply?(): void;
  onTerminal?(): void;
  onClose(): void;
  onRefresh(): void;
  onInstall(source: string, scope: SidebarPluginScope): void;
  onRemove(plugin: SidebarPluginPackage): void;
  onUpdate(): void;
};

const scopeText: Record<SidebarPluginScope, string> = {
  user: "用户",
  project: "当前项目",
};

/** 渲染 Pi 插件清单与包管理操作。 */
export function SettingsView({
  plugins,
  error,
  loading,
  operation,
  canApply,
  pending,
  commands,
  onApply,
  onTerminal,
  onClose,
  onRefresh,
  onInstall,
  onRemove,
  onUpdate,
}: SettingsViewProps) {
  const [source, setSource] = useState("");
  const [scope, setScope] = useState<SidebarPluginScope>("user");
  const workspaceAvailable = plugins?.workspaceAvailable ?? false;
  const packages = plugins?.packages ?? [];
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = source.trim();
    if (!value || loading || (scope === "project" && !workspaceAvailable)) return;
    onInstall(value, scope);
  };

  return (
    <section id="settings" aria-label="设置">
      <header className="settings-heading">
        <button
          id="settings-back"
          className="quiet icon-button"
          type="button"
          onClick={onClose}
          title="返回对话"
          aria-label="返回对话"
        >
          <span className="icon i-back" aria-hidden="true" />
        </button>
        <h1>插件与设置</h1>
      </header>

      <div className="settings-body">
        <div className="settings-section-heading">
          <div className="settings-section-title">
            <h2>Pi 插件</h2>
            {plugins ? <span className="plugin-count">{packages.length}</span> : null}
          </div>
          <div className="settings-actions">
            <button
              id="plugins-refresh"
              className="quiet icon-button"
              type="button"
              disabled={loading}
              onClick={onRefresh}
              title="刷新插件"
              aria-label="刷新插件"
            >
              <span className="icon i-refresh" aria-hidden="true" />
            </button>
            <button
              id="plugins-update"
              className="quiet settings-command"
              type="button"
              disabled={loading || packages.length === 0}
              onClick={onUpdate}
            >
              更新全部
            </button>
          </div>
        </div>

        <form className="plugin-install" onSubmit={submit}>
          <label className="sr-only" htmlFor="plugin-source">
            插件来源
          </label>
          <input
            id="plugin-source"
            value={source}
            disabled={loading}
            placeholder="npm 包、Git 地址或本地路径"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setSource(event.target.value)}
          />
          <label className="sr-only" htmlFor="plugin-scope">
            安装作用域
          </label>
          <select
            id="plugin-scope"
            value={scope}
            disabled={loading}
            onChange={(event) => setScope(event.target.value as SidebarPluginScope)}
          >
            <option value="user">用户</option>
            <option value="project" disabled={!workspaceAvailable}>
              当前项目
            </option>
          </select>
          <button
            id="plugin-install"
            className="plugin-install-button"
            type="submit"
            disabled={loading || !source.trim() || (scope === "project" && !workspaceAvailable)}
          >
            <span className="icon i-plus" aria-hidden="true" />
            安装
          </button>
        </form>

        <div className="plugin-status" aria-live="polite">
          {loading ? (
            <span id="plugins-loading">{operation ? `正在${operation}…` : "正在读取插件…"}</span>
          ) : (
            <span>
              {pending
                ? "已配置，等待应用"
                : commands
                  ? `Pi 已重启，发现 ${commands.length} 个扩展命令`
                  : "可重新加载当前 Pi 的插件配置"}
            </span>
          )}
        </div>
        <div className="settings-actions">
          <button
            id="plugins-apply"
            type="button"
            disabled={loading || !canApply}
            onClick={onApply}
            title="会话空闲时，重启 Pi 并接续当前会话"
          >
            应用插件变更
          </button>
          {onTerminal && (
            <button
              id="plugins-terminal"
              className="quiet"
              type="button"
              onClick={onTerminal}
              title="以独立终端会话使用终端专属插件"
            >
              打开 Pi 终端
            </button>
          )}
        </div>
        {!canApply && pending && <p>请等任务和审批结束后再应用。</p>}
        {commands && commands.length > 0 && (
          <details>
            <summary>当前扩展命令</summary>
            <ul>
              {commands.map((name) => (
                <li key={name}>/{name}</li>
              ))}
            </ul>
          </details>
        )}
        {error ? (
          <p id="plugins-error" className="error" role="alert">
            {error}
          </p>
        ) : null}

        <div className="plugin-list" role="list" aria-busy={loading}>
          {packages.map((plugin) => (
            <div
              className="plugin-row"
              role="listitem"
              key={`${plugin.scope}:${plugin.source}`}
              data-plugin-source={plugin.source}
              data-plugin-scope={plugin.scope}
            >
              <div className="plugin-main">
                <div className="plugin-source">{plugin.source}</div>
                <div className="plugin-meta">
                  <span className="plugin-scope">{scopeText[plugin.scope]}</span>
                  {plugin.filtered ? (
                    <span className="plugin-filtered">已自定义加载范围</span>
                  ) : null}
                </div>
                {plugin.installedPath ? (
                  <div className="plugin-path" title={plugin.installedPath}>
                    {plugin.installedPath}
                  </div>
                ) : null}
              </div>
              <button
                className="quiet plugin-remove"
                type="button"
                disabled={loading}
                onClick={() => onRemove(plugin)}
                aria-label={`移除插件 ${plugin.source}`}
              >
                移除
              </button>
            </div>
          ))}
          {plugins && packages.length === 0 ? (
            <div className="plugin-empty" role="status">
              还没有配置 Pi 插件
            </div>
          ) : null}
          {!plugins && !loading ? (
            <div className="plugin-empty" role="status">
              无法读取 Pi 插件
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
