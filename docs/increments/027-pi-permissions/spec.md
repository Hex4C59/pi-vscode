# 使用 Pi 权限插件

## Problem
侧栏自带的三档模式与当前 Pi 插件提供的权限规则不同。

## Scope
- **In**：连接和重载时发现权限入口，打开 Pi 原生模式选择，移除内置策略和旧权限偏好读取。
- **Out**：修改用户安装的 Pi 插件。

## Acceptance Criteria
- AC-01：仅在当前 Pi 注册 permissions 扩展命令时显示入口。
- AC-02：Pi 提供选项，选择和取消交给 Pi，保留会话与草稿。
- AC-03：应用插件变更后更新入口，审批由实际加载的插件执行。

## User Stories（可选）
- US-01：用户在终端和侧栏使用同一权限插件。

## Open Questions
无。
