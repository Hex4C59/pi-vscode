// 标题插件夹具：模拟模型在首轮回复结束后异步返回会话名称。
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function autoTitle(pi: ExtensionAPI) {
  pi.on("agent_settled", () => {
    setTimeout(() => pi.setSessionName("首轮问候"), 150);
  });
}
