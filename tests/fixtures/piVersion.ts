// 测试辅助：从随包 Pi 的清单取版本，升级时断言不用跟着改。
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const manifest = JSON.parse(
  readFileSync(
    resolve("node_modules", "@earendil-works", "pi-coding-agent", "package.json"),
    "utf8",
  ),
) as { version: string };

/** 锁文件实际安装的 Pi 版本。 */
export const piVersion = manifest.version;
