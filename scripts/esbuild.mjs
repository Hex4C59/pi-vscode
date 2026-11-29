// 打包：分别生成扩展宿主和 webview 的脚本，Pi CLI 随 npm 依赖分发。
import * as esbuild from "esbuild";

const shared = {
  bundle: true,
  sourcemap: true,
  logLevel: "info",
};
const host = {
  ...shared,
  entryPoints: ["src/extension.ts"],
  format: "cjs",
  platform: "node",
  target: "node22",
  external: ["vscode", "@earendil-works/pi-coding-agent"],
  outfile: "out/extension.js",
};
const watch = process.argv.includes("--watch");
const webview = {
  ...shared,
  entryPoints: ["src/webview/main.tsx"],
  jsx: "automatic",
  minify: !watch,
  target: "es2022",
  outfile: "out/chat.js",
};

const toolPermissions = {
  ...host,
  entryPoints: ["src/host/pi/toolPermissions.ts"],
  outfile: "out/toolPermissions.js",
};
const piPluginsWorker = {
  ...shared,
  entryPoints: ["src/host/pi/piPluginsWorker.ts"],
  format: "esm",
  platform: "node",
  target: "node22",
  external: ["@earendil-works/pi-coding-agent"],
  outfile: "out/piPluginsWorker.mjs",
};
const builds = [host, webview, toolPermissions, piPluginsWorker];

if (watch) {
  const contexts = await Promise.all(builds.map((options) => esbuild.context(options)));
  await Promise.all(contexts.map((ctx) => ctx.watch()));
} else {
  await Promise.all(builds.map((options) => esbuild.build(options)));
}
