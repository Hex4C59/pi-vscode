# 功能地图

每条路径从用户动作开始。用例在独立桌面编辑器中运行真实 Pi CLI，本地 HTTP 模型返回固定的 SSE 响应。自动用例在 `tests/e2e/sidebar.test.ts`，工作台选择器集中在 `tests/e2e/workbench.ts`。步骤报告保存在 `test-results/e2e/`。

## E2E-01 在辅助侧栏发送选区并修改文件

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 按 Ctrl+Shift+P（macOS 为 Cmd+Shift+P），运行 `Pi: 打开侧栏` | Secondary Side Bar、Pi、模型控件 `#model` | Pi 位于辅助侧栏，模型显示 `e2e/fixture` |
| 在资源管理器打开 `fixture.txt`，按 Ctrl+A 或 Cmd+A，点击「＋ 选区」 | 编辑器、`#attach`、`#prompt` | 草稿含 `fixture.txt:1-1` 和选中的文本 |
| 输入 `E2E 修改文件` 后按 Enter | `#prompt` | 实际模型请求含改动描述和选区 |
| 展开 edit 工具记录 | `.tool summary`、完成标记 `[data-status="done"]` | 卡片显示完成和目标路径，磁盘文件变为 `edited through Pi` |
| 等待回复 | `.assistant`、`#prompt` | 显示加粗文本和代码块，草稿清空，远程图片不渲染 |

## E2E-02 停止流式回复后继续提问

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 打开 Pi，输入 `E2E 慢速回复` 后按 Enter | `#prompt`、`.assistant`、`#stop` | 可见部分回复和停止按钮，模型仍在流式输出 |
| 点击「停止」 | `#stop`、`.notice` | 页面提示「已停止。」，停止按钮隐藏，本地模型观察到连接取消 |
| 输入 `E2E 下一轮` 后按 Enter | `#prompt`、`.assistant strong` | 获得下一轮的完整回复 |

## E2E-03 重开侧栏并开始新会话

| 用户动作 | 定位 | 预期结果 |
| --- | --- | --- |
| 发送 `E2E 保留历史`，收到回复后输入 `E2E 未发送草稿` | `#entries`、`#prompt` | 有一轮完整记录和未发送的草稿 |
| 从命令面板运行 `View: Toggle Secondary Side Bar Visibility`，再运行 `Pi: 打开侧栏` | Secondary Side Bar、`#entries`、`#prompt` | 侧栏先隐藏后出现，恢复用户消息、回复和草稿 |
| 点击「＋ 新会话」 | `#new-session`、`#entries`、`#empty` | 旧历史清空，起始页可见，可以继续提问 |
