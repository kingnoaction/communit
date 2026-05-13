import { BrowserAdapter } from "./browserAdapter.js";

const DOUBAO_PROMPT_SELECTORS = [
  "textarea[placeholder='发消息...']",
  "textarea.semi-input-textarea",
  "textarea",
  "[contenteditable='true']"
];

const DOUBAO_OUTPUT_SELECTORS = [
  "[class*='answerBox']",
  "[class*='answer']",
  "[class*='response']",
  "[class*='markdown']",
  "[class*='assistant']",
  "[class*='rich-text']"
];

const DOUBAO_NEW_CHAT_SELECTORS = [
  "button:has-text('新对话')",
  "[role='button']:has-text('新对话')",
  "text=新对话"
];

const DOUBAO_HOME_FEED_MARKERS = [
  "你好，我是豆包",
  "内容由豆包 AI 生成，请仔细甄别",
  "下载电脑版",
  "资讯：",
  "PPT 生成",
  "图像生成",
  "帮我写作",
  "翻译",
  "编程"
];

const DOUBAO_TAIL_NOISE_PATTERNS = [
  /\n聊聊新话题[\s\S]*$/u,
  /\n内容由\s*AI\s*生成.*$/u,
  /\n快速[\s\S]*$/u
];

export class DoubaoAdapter extends BrowserAdapter {
  promptSelectorCandidates() {
    return this.selectorCandidates(this.platform.promptSelectors, DOUBAO_PROMPT_SELECTORS);
  }

  outputSelectorCandidates() {
    return this.selectorCandidates(this.platform.outputSelectors, DOUBAO_OUTPUT_SELECTORS).filter(
      (selector) => !["main", "body"].includes(String(selector || "").trim().toLowerCase())
    );
  }

  async afterPageLoad(page) {
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(1200);
  }

  async preparePromptEnvironment(page, { onEvent, background }) {
    this.emitStage(
      onEvent,
      "preparing",
      `${this.platform.name} 正在切换到新对话，避免历史内容干扰。`,
      { background }
    );

    const clicked = await this.clickFirstVisible(page, DOUBAO_NEW_CHAT_SELECTORS);
    if (clicked) {
      await page.waitForTimeout(1200);
    }
  }

  async readLatestText(page, selectors, options = {}) {
    for (const selector of selectors) {
      const locator = page.locator(selector);
      const count = await locator.count().catch(() => 0);
      if (count === 0) {
        continue;
      }

      const startIndex = Math.max(0, count - 8);
      for (let index = count - 1; index >= startIndex; index -= 1) {
        const rawText = await locator.nth(index).innerText().catch(() => "");
        const text = this.normaliseResponseText(rawText, options);
        if (text && !this.looksLikeHomeFeedText(text)) {
          return text;
        }
      }
    }

    return "";
  }

  async streamLatestText(options) {
    const {
      page,
      selectors,
      onEvent,
      signal,
      prompt,
      initialText = "",
      timeoutMs = 90000,
      pollIntervalMs = 1000,
      stablePollCount = 5
    } = options;

    let previousText = initialText;
    let stableCount = 0;
    let firstResponseSeenAt = 0;
    const startedAt = Date.now();

    while (Date.now() - startedAt < timeoutMs) {
      if (signal?.aborted) {
        throw new Error("请求已取消。");
      }

      const currentText = await this.readLatestText(page, selectors, {
        prompt,
        initialText
      });

      if (!firstResponseSeenAt && currentText) {
        firstResponseSeenAt = Date.now();
      }

      if (!firstResponseSeenAt && Date.now() - startedAt > 25000) {
        throw new Error(`${this.platform.name} 长时间未返回内容，请检查登录状态后重试。`);
      }

      if (currentText && currentText !== previousText) {
        const delta = currentText.startsWith(previousText)
          ? currentText.slice(previousText.length)
          : currentText;

        previousText = currentText;
        stableCount = 0;
        this.emit(onEvent, "delta", {
          delta,
          text: currentText
        });
      } else if (currentText) {
        stableCount += 1;
      }

      if (previousText && stableCount >= stablePollCount) {
        return previousText;
      }

      await page.waitForTimeout(pollIntervalMs);
    }

    if (!previousText) {
      throw new Error(`${this.platform.name} 没有读取到可见输出。`);
    }

    return previousText;
  }

  looksLikeHomeFeedText(text) {
    const source = String(text || "").trim();
    if (!source) {
      return false;
    }

    const markerHits = DOUBAO_HOME_FEED_MARKERS.filter((marker) => source.includes(marker)).length;
    return markerHits >= 3;
  }

  finaliseResponseText(rawText, options = {}) {
    let text = super.finaliseResponseText(rawText, options);

    DOUBAO_TAIL_NOISE_PATTERNS.forEach((pattern) => {
      text = text.replace(pattern, "").trim();
    });

    return this.looksLikeHomeFeedText(text) ? "" : text;
  }
}
