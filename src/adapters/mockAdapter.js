import { BaseAdapter } from "./baseAdapter.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class MockAdapter extends BaseAdapter {
  async run({ prompt, attachments = [], onEvent, signal }) {
    this.emit(onEvent, "start", {
      message: `${this.platform.name} 模拟会话已启动。`
    });

    const attachmentSummary =
      attachments.length > 0
        ? `\n\n收到附件：${attachments.map((attachment) => attachment.name).join("、")}`
        : "";

    const fullText = [
      `这是 ${this.platform.name} 的模拟输出，用来验证对话界面、流式刷新和平台分发是否正常。`,
      `收到的提示词：${prompt}${attachmentSummary}`,
      "当前平台仍处于 mock 模式，不依赖真实账号或浏览器会话。",
      "切换到 browser 模式后，会尝试打开真实网页并复用本地登录状态。"
    ].join("\n\n");

    const chunks = fullText.split(/(\s+|[，。；：])/).filter(Boolean);
    let merged = "";

    for (const chunk of chunks) {
      if (signal?.aborted) {
        this.emit(onEvent, "error", { error: "请求已取消。" });
        return;
      }

      merged += chunk;
      this.emit(onEvent, "delta", {
        delta: chunk,
        text: merged
      });
      await sleep(60 + Math.floor(Math.random() * 120));
    }

    this.emit(onEvent, "complete", { text: merged });
  }
}
