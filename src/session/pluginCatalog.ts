// 插件目录端口：声明 Pi 插件包的读取与变更，由宿主适配器实现。
import type { SidebarPluginScope, SidebarPluginsSnapshot } from "../contracts/sidebar";

/** 一个窗口的 Pi 插件包目录；操作按调用顺序串行执行。 */
export interface PluginCatalog {
  read(): Promise<SidebarPluginsSnapshot>;
  install(source: string, scope: SidebarPluginScope): Promise<SidebarPluginsSnapshot>;
  remove(source: string, scope: SidebarPluginScope): Promise<SidebarPluginsSnapshot>;
  update(): Promise<SidebarPluginsSnapshot>;
}
