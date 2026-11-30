# V2 安装版验证

Windows VSCodium 使用 `out/pi-vscode-0.1.0.vsix`。E2E-08 验证原位改名与 Pi 历史同步，E2E-14 验证 Diff 与写入决定，E2E-25 验证运行队列，E2E-30 验证深浅主题与窄栏布局，E2E-32 验证具名档位与草稿。记录和截图在 `test-results/e2e/2026-11-29T09-18-13.199Z-TpBOzX/`。

E2E-34 首次安装到独立测试配置时超时，单独运行后通过，见 `test-results/e2e/2026-11-29T09-21-30.246Z-VFYjzt/verification.json`。

类型检查、lint、格式和增量文档检查通过。完整集成与属性测试 171 项通过、3 项失败、2 项跳过。失败项与之前的 Windows 基线相同，涉及两个文件归属断言和 RPC 临时目录清理。见 `test-results/020/full.log`。

## 0.1.7 主题与对话布局

用户提供的 Copilot 截图和 One Dark Pro 3.20.7 下的 VSCodium 安装版实测，聊天背景均为 `#21252B`，提问气泡均为 `#282E36`，输入框均为 `#1D1F23`。对应取样坐标见 `test-results/chat-theme-pixels-verified.json`。

E2E-30 通过 Dark Modern 和 Light Modern 的 280、320、400 px 侧栏检查，以及 One Dark Pro 的短消息对照。截图见 `test-results/e2e/2026-11-29T13-34-14.720Z-AsWePT/E2E-30/one-dark-pro-sidebar.png`。E2E-27 验证输入框下方的权限操作、会话接续和重载，见 `test-results/e2e/2026-11-29T13-41-20.233Z-kT5kYg/verification.json`。

13 项输入区、权限和队列组件检查通过。完整集成与属性测试 171 项通过、3 项失败、2 项跳过，失败项与上面的 Windows 基线一致，见 `test-results/chat-theme-full.log`。系统 VSCodium CLI 确认安装 `hex4c59.pi-vscode@0.1.7`。

## 0.1.8 新窗口欢迎页与会话接续

0.1.7 在 280 px 侧栏中把欢迎图标放在记录区中线左侧 115 px。复现结果见 `test-results/welcome-before.log`。0.1.8 的 E2E-05 在 280 和 540 px 下测得偏差在 1 px 内，试写按钮填入草稿并聚焦输入框。「打开会话历史」可以选回原会话并继续写入同一会话文件。

E2E-04 核对重载后已有对话和空会话各自的 ID。STARTUP-02 在新的测试窗口加载工作区已有记录，并能向前翻页。安装版报告和欢迎页截图保存在 `test-results/e2e/2026-11-29T14-08-16.296Z-cFQ5YQ/`。系统 VSCodium CLI 确认安装 `hex4c59.pi-vscode@0.1.8`。

类型、lint 和格式检查通过。完整集成与属性测试 171 项通过、3 项失败、2 项跳过。失败用例与既有 Windows 基线一致，见 `test-results/welcome-suite.log`。

## 0.1.9 新会话等待与底部控件

在独立窗口延迟 Pi 的 `new_session` 回执，0.1.8 进入忙碌状态，模型和权限按钮禁用，界面缺少等待提示。0.1.9 在相同条件下显示等待提示并允许返回原会话。E2E-35 核对保留草稿、恢复旧会话、新会话确认后的三个菜单，以及发送草稿后收到本地测试模型的回复。E2E-05 的会话恢复路径通过。

0.1.8 复现记录在 `test-results/new-controls-before.log`。0.1.9 安装版截图和报告在 `test-results/e2e/2026-11-29T14-50-38.792Z-TbU33c/`。完整集成与属性测试 172 项通过、3 项失败、2 项跳过，失败项与 Windows 基线一致，见 `test-results/new-controls-suite.log`。VSCodium CLI 确认系统安装版本为 `hex4c59.pi-vscode@0.1.9`。
