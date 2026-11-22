// 测试配置：快速运行集成与属性测试，桌面用例单选。
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      { test: { name: "integration", include: ["tests/integration/**/*.test.ts"] } },
      { test: { name: "property", include: ["tests/property/**/*.test.ts"] } },
      {
        test: {
          name: "e2e",
          include: ["tests/e2e/**/*.test.ts"],
          testTimeout: 90_000,
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
