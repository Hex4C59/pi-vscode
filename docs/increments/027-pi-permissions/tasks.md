# 当前 Pi 权限任务清单

## Phase 1: Setup
- [x] **T001** 核对已安装权限插件和 RPC 选项 · docs/increments/027-pi-permissions/spec.md

## Phase 2: Foundational
- [x] **T002** 移除启动注入和旧持久偏好 · src/host/pi/piLauncher.ts

## Phase 3: 使用 Pi 权限（P1）
### Tests（如适用）
- [x] **T003** [US1] 验证加载和退出连接的命令发现 · tests/integration/permissionPi.test.ts
### Implementation
- [x] **T004** [US1] 渲染真实入口并应答 Pi 弹窗 · src/webview/permissionPicker.tsx

## Final Phase: Polish
- [x] **T005** 验证真实菜单与移除后入口 · tests/e2e/toolPermissions.test.ts

## AC 覆盖自检
| AC | 覆盖任务 |
| :--- | :--- |
| AC-01 | T002、T003 |
| AC-02 | T004、T005 |
| AC-03 | T002、T005 |
