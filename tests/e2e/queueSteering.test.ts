// E2E-25：在真实 Pi 的流式轮次里插话、追加，并在停止时取回队列文字。
import { until } from "./cdp";
import {
  queueFollowUpText,
  queuePromptText,
  queueReplyText,
  queueSteeringText,
} from "../fixtures/fake-model-server";
import { scenario } from "./scenario";

scenario(
  "E2E-25",
  "运行中追加排队，停止时取回；插话进入下一次模型请求",
  async ({ ui, desktop, step, directory, artifacts }) => {
    await step("发送慢速请求并提交追加消息", async () => {
      await ui.replaceDraft(queuePromptText);
      await ui.enter();
      await until("停止按钮可见且已输出部分回复", () =>
        ui.view(
          `d.querySelector('#stop')?.checkVisibility() === true && !!d.querySelector('.assistant')`,
        ),
      );
      await ui.replaceDraft(queueFollowUpText);
      await ui.click("#queue-mode");
      artifacts.push(
        await desktop.screenshot(directory, "queue-menu.png", await ui.sidebarBounds()),
      );
      await ui.click("#queue-follow-up");
      await until("队列区把这条标为追加", () =>
        ui.view(
          `d.querySelector('#queue [data-kind="follow_up"]')?.textContent.includes(${JSON.stringify(queueFollowUpText)}) === true`,
        ),
      );
    });
    await step("停止本轮并把追加消息还给草稿", async () => {
      await ui.click("#stop");
      await until("队列清空且草稿恢复追加内容", () =>
        ui.view(
          `!d.querySelector('#queue') && d.querySelector('#prompt')?.value === ${JSON.stringify(queueFollowUpText)}`,
        ),
      );
    });
    await step("重新发送并在流式回复中提交插话", async () => {
      await ui.replaceDraft(queuePromptText);
      await ui.enter();
      await until("停止按钮再次可见", () =>
        ui.view(`d.querySelector('#stop')?.checkVisibility() === true`),
      );
      await ui.replaceDraft(queueSteeringText);
      await ui.click("#queue-mode");
      await until("菜单首项获得焦点", () => ui.view("d.activeElement.id === 'queue-follow-up'"));
      await ui.arrowDown();
      await until("插话动作获得焦点", () => ui.view("d.activeElement.id === 'queue-steer'"));
      await ui.enter();
      await until("队列区把这条标为插话", () =>
        ui.view(
          `d.querySelector('#queue [data-kind="steering"]')?.textContent.includes(${JSON.stringify(queueSteeringText)}) === true`,
        ),
      );
    });
    await step("插话进入下一次模型请求", async () => {
      desktop.model.releaseQueue();
      await until("模型收到插话并回复", () =>
        desktop.model.requests.some(({ text }) => text.includes(queueSteeringText)),
      );
      await until("侧栏显示队列回复", () =>
        ui.view(
          `d.querySelector('#entries')?.textContent.includes(${JSON.stringify(queueReplyText)}) === true`,
        ),
      );
    });
  },
);
