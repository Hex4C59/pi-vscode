# 图片附件预览卡片 — 任务清单

## Phase 1: Setup

- [x] **T001** 登记 017，确定用户路径和验收条件 · `docs/increments/README.md`、`docs/increments/017-image-preview/spec.md`

## Phase 2: Foundational

- [x] **T002** 增加图片预览请求与回执消息，并只对 `img-src` 放开 `data:` · `src/contracts/sidebar.ts`、`src/host/vscode/chatHtml.ts`
- [x] **T003** 宿主按引用标识返回 data URL：文件图片读当前内容，剪贴板图片用保存的快照，错误只带回执 · `src/host/vscode/attachments.ts`、`src/host/vscode/chatBridge.ts`
- [x] **T004** 页面保存预览并在作用域变化、引用移除和成功回执清空引用时一并清理 · `src/webview/sidebarState.ts`、`src/webview/chatApp.tsx`

## Phase 3: 图片附件显示为缩略图卡片（P1）

### Tests（如适用）

**Wave 1**

- [x] **T005** [P] [US1] 先写集成与属性用例：文件预览返回原字节、文件更新后重新读取、删除后报错、未知标识报错；剪贴板预览不随调用方改动字节变化；缩略图只跟随仍存在的引用 · `tests/integration/imageAttachments.test.ts`、`tests/integration/clipboardScreenshots.test.ts`、`tests/property/imageAttachments.test.ts`
- [x] **T006** [P] [US1] 先写页面渲染用例：恢复的图片引用渲染为带文件名和移除按钮的卡片 · `tests/integration/composer.test.ts`
- [x] **T007** [P] [US1] 在桌面用例的图片等待条件中加入缩略图实际加载断言 · `tests/e2e/imageAttachments.test.ts`、`tests/e2e/clipboardScreenshots.test.ts`

### Implementation

**Wave 2**

- [x] **T008** [US1] 图片引用渲染为缩略图卡片：占位图标、文件名标签、展开/收起和保留无障碍名称的移除按钮 · `src/webview/composer.tsx`、`media/chat.css`、`media/icons/image.svg`
- [x] **T009** [US1] 页面发现图片缺少预览时按引用标识请求，结果写入页面内存状态 · `src/webview/chatApp.tsx`、`src/webview/sidebarState.ts`

**Checkpoint**：选择本地图片或粘贴截图后，引用区出现缩略图卡片；展开、收起和移除都正常；收起再打开侧栏后缩略图重新出现。

## Final Phase: Polish

- [x] **T010** 更新功能地图、架构说明和验收记录 · `docs/verification/feature-map.md`、`ARCHITECTURE.md`、`docs/increments/017-image-preview/verification.md`
- [x] **T011** 运行类型、lint、格式、集成/属性测试和 E2E-22、E2E-23、E2E-24，记录被测版本、结果和证据路径 · `docs/increments/017-image-preview/verification.md`
- [x] **T012** 更新增量索引和下一个可用编号 · `docs/increments/README.md`

## AC 覆盖自检

| AC | 覆盖任务 |
| :--- | :--- |
| AC-01 | T006、T008 |
| AC-02 | T003、T005 |
| AC-03 | T008 |
| AC-04 | T005、T006、T008 |
| AC-05 | T004、T007、T009、T011 |
| AC-06 | T004、T005、T011 |
| AC-07 | T002 |
