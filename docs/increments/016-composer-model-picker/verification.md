# 016 输入区模型菜单验收

## 紧凑浮窗实机验收

最终安装包 `test-results/compact-picker/pi-compact-picker.vsix` 已安装到 ENIAC，前端脚本、主样式和滑块样式均已核对。E2E-32 在 280、400、640 px 侧栏中核对浮窗尺寸、按钮位置和视口边界，并通过模型切换、键盘调整档位、拖动至最高档、保留草稿和会话的断言。报告和截图在 `test-results/e2e/2026-11-28T09-45-14.255Z-Q0ADXy/`。红灯记录与候选包复测记录在 `test-results/compact-picker/`。

## 历史等宽面板验收

本轮以 `origin/master` 的 `85ffbf9` 为视觉参照。最终安装包 `test-results/master-picker/pi-master-picker.vsix` 的 SHA-256 为 `497ecc49ced631dec6f6b1b61b534bad5415783abd8dd4b42182f032419f8736`。ENIAC 安装后的前端脚本、主样式和滑块样式均已核对。

VSCodium 1.143.17232 通过 E2E-12、30、32。280、320、400 像素下弹窗与输入框同宽。真实鼠标拖动和键盘操作后，同一会话记录依次出现 medium、high、max，草稿保留。报告和截图在 `test-results/e2e/2026-11-28T09-03-59.104Z-OaclnY/`，全量 163 项测试日志在 `test-results/master-picker/tests.log`。

## 历史验证（候选平铺与原生档位下拉框）

在 `e9c3c59` 加本轮工作区改动的 VSIX 上，VSCodium 1.143.17232 运行 `E2E-12`、`E2E-30` 和 `E2E-32` 全部通过。`E2E-32` 在 280、320 和 400 像素宽度下检查菜单边界和 Escape 关闭。切换到推理模型并选择 `high` 后，测试扩展记录了同一会话的生效模型与档位，文字草稿保留，模型请求数为零。

- 桌面报告在 `test-results/e2e/2026-11-28T08-49-12.279Z-MpSdZy/verification.json`，步骤、截图和 Pi 记录在同目录的 `E2E-32/`。
- 首个组件断言在旧版因缺少按钮失败，结果在 `test-results/model-picker/red.log`。全量集成与属性测试 163 项通过，日志在 `test-results/model-picker/tests.log`。类型、lint 和格式检查均通过。
- `test-results/model-picker/pi-model-picker.vsix` 的 SHA-256 为 `48287268db311b861e910bbc323628fe7bfc6af47106558e321b94eb5eb2d578`。当时在 ENIAC 安装此包时，安装目录中的脚本与样式校验通过。
