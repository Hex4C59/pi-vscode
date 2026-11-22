---
name: verify-pi-vscode
description: 在修改 Pi VS Code 扩展的侧栏、会话、RPC、打包或验收规则时，按功能地图运行验证并留下证据。
---

# 验证 Pi VS Code 扩展

1. 从仓库根目录读取 `docs/verification/feature-map.md` 和 `docs/verification/reliability-checklist.md`。写代码前列出受影响的用户路径和可观察结果。修缺陷时先复现，适合自动化的行为补充失败用例。
2. 按变更选取匹配的可靠性条目。先运行 `npm run check` 和 `npm test`。与用户路径有关的变更运行 `npm run test:e2e -- -t '<用例 ID>'`，多条路径可以合并为正则。分发相关变更使用干净配置和当前构建的 VSIX。
3. 通过截图、日志、文件结果或模型请求记录验证实际行为。处理失败时先找到具体步骤及原因，再修复和复验。对同一失败完成三轮诊断和复验仍未解决时，将失败步骤、已尝试的修复和报告路径交给维护者。
4. 交付时记录执行的命令、用例 ID、结果和报告路径。尚未执行 E2E 时运行 `npm run test:e2e -- --record-none` 留证。候选 SHA 或工作区内容有变化时重新检查关联路径。标注脏工作区报告的范围。
5. 既有预期的产品行为发生变化时，在提交说明中单列验收规则变化，并让维护者复核。CI 生效后以基础分支版本执行受保护的基准用例。详见 `docs/verification/ci-gate.md`。
