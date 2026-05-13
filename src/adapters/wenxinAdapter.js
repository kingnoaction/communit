import { BrowserAdapter } from "./browserAdapter.js";

const WENXIN_PROMPT_SELECTORS = [
  "[contenteditable='true'][role='textbox']",
  "[contenteditable='true']",
  "textarea"
];

const WENXIN_OUTPUT_SELECTORS = [
  "[class*='markdown']",
  "[class*='message'] [class*='content']",
  "[class*='message'] [class*='markdown']",
  "[class*='answer'] [class*='content']",
  "[class*='answer'] [class*='markdown']",
  "[class*='response'] [class*='content']",
  "[class*='response'] [class*='markdown']",
  "[class*='assistant'] [class*='content']",
  "[class*='assistant'] [class*='markdown']",
  "[class*='message']",
  "[class*='answer']",
  "[class*='response']"
];

const WENXIN_SEARCH_TOGGLE_SELECTORS = [
  "button:has-text('全网搜索')",
  "[role='button']:has-text('全网搜索')",
  "button:has-text('联网搜索')",
  "[role='button']:has-text('联网搜索')",
  "button:has-text('搜索增强')",
  "[role='button']:has-text('搜索增强')",
  "button:has-text('深度搜索')",
  "[role='button']:has-text('深度搜索')"
];

const WENXIN_SEARCH_PROGRESS_PATTERNS = [
  /开始全网搜索/u,
  /正在全网搜索/u,
  /全网搜索中/u,
  /正在联网搜索/u,
  /联网搜索中/u,
  /正在检索/u,
  /检索中/u,
  /搜索中/u,
  /搜索\s*\d+\s*个网页/iu
];

const WENXIN_GENERATING_PATTERNS = [/思考中/u, /回答中/u, /生成中/u, /整理中/u];

const WENXIN_STOP_SELECTORS = [
  "button:has-text('停止生成')",
  "button:has-text('停止回答')",
  "[role='button']:has-text('停止生成')",
  "[role='button']:has-text('停止回答')"
];

const WENXIN_SEARCH_ONLY_PATTERNS = [
  /开始全网搜索/u,
  /正在全网搜索/u,
  /正在联网搜索/u,
  /搜索中/u,
  /检索中/u
];

const WENXIN_PLATFORM_ERROR_PATTERNS = [
  /当前访问环境存在异常/u,
  /请更换浏览器.*再尝试提问/u,
  /访问环境存在异常/u
];

const WENXIN_HOME_FEED_MARKERS = [
  "深度分析需求并解答，你需要什么帮助？",
  "文心 5.1 快速",
  "创意写作",
  "阅读分析",
  "智慧绘图",
  "网页工坊",
  "智能翻译",
  "案例推荐",
  "如何拥有自己的个人网站？"
];

const WENXIN_LOGGED_OUT_MARKERS = ["未登录", "登录", "暂无记录，快去对话吧~"];

export class WenxinAdapter extends BrowserAdapter {
  backgroundHeadless() {
    return false;
  }

  promptSelectorCandidates() {
    return this.selectorCandidates(WENXIN_PROMPT_SELECTORS);
  }

  outputSelectorCandidates() {
    const inheritedSelectors = (this.platform.outputSelectors || []).filter((selector) => {
      const normalized = String(selector || "").trim().toLowerCase();
      return normalized && normalized !== "main" && normalized !== "body";
    });

    return this.selectorCandidates(inheritedSelectors, WENXIN_OUTPUT_SELECTORS);
  }

  async afterPageLoad(page) {
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(1800);
  }

  async preparePromptEnvironment(page, { onEvent }) {
    this.emitStage(onEvent, "preparing", `${this.platform.name} 正在优先切换到纯回答模式。`);
    await this.disableSearchMode(page);
  }

  async disableSearchMode(page) {
    for (const selector of WENXIN_SEARCH_TOGGLE_SELECTORS) {
      const locator = page.locator(selector).first();
      const visible = await locator.isVisible().catch(() => false);
      if (!visible) {
        continue;
      }

      const isActive = await locator
        .evaluate((node) => {
          const read = (name) => String(node.getAttribute(name) || "").toLowerCase();
          const className = String(node.className || "").toLowerCase();
          const dataState = read("data-state");
          const ariaPressed = read("aria-pressed");
          const ariaChecked = read("aria-checked");
          const ariaCurrent = read("aria-current");
          const dataSelected = read("data-selected");

          return (
            ariaPressed === "true" ||
            ariaChecked === "true" ||
            ariaCurrent === "true" ||
            ariaCurrent === "page" ||
            dataSelected === "true" ||
            dataState === "checked" ||
            dataState === "active" ||
            /active|selected|checked|current|enabled|is-on|on/.test(className)
          );
        })
        .catch(() => false);

      if (isActive) {
        await locator.click({ force: true });
        await page.waitForTimeout(600);
      }
    }
  }

  async detectBlockedState(page) {
    const blocked = await super.detectBlockedState(page);
    if (blocked) {
      return blocked;
    }

    const snapshot = await this.readPageSnapshot(page);
    if (this.looksLikeLoggedOutHome(snapshot)) {
      return this.platform.loginRequiredMessage || `${this.platform.name} 当前未登录，请先在浏览器中完成登录。`;
    }

    return "";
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
        if (text && !this.looksLikeSearchOnlyText(text) && !this.looksLikeHomeFeedText(text)) {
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
      timeoutMs = 180000,
      pollIntervalMs = 1000,
      stablePollCount = 4
    } = options;

    let previousText = initialText;
    let stableCount = 0;
    let stage = "answering";
    const startedAt = Date.now();

    while (Date.now() - startedAt < timeoutMs) {
      if (signal?.aborted) {
        throw new Error("请求已取消。");
      }

      const blocked = await this.detectBlockedState(page);
      if (blocked) {
        throw new Error(blocked);
      }

      const searching = await this.isSearching(page);
      if (searching && stage !== "searching") {
        stage = "searching";
        this.emitStage(onEvent, "searching", `${this.platform.name} 正在尝试绕开全网搜索并提取稳定回答。`);
      }

      if (!searching && stage !== "answering") {
        stage = "answering";
        this.emitStage(onEvent, "answering", `${this.platform.name} 正在生成回答。`);
      }

      const currentText = await this.readLatestText(page, selectors, {
        prompt,
        initialText
      });

      if (this.looksLikePlatformErrorText(currentText)) {
        throw new Error(`${this.platform.name} 返回环境异常，请稍后重试或重新校验账号。`);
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

      const generating = await this.isGenerating(page);
      if (previousText && stableCount >= stablePollCount && !searching && !generating) {
        return previousText;
      }

      await page.waitForTimeout(pollIntervalMs);
    }

    if (!previousText) {
      throw new Error(`${this.platform.name} 未提取到稳定回答，请稍后重试。`);
    }

    if (this.looksLikeSearchOnlyText(previousText)) {
      throw new Error(`${this.platform.name} 进入全网搜索流程，未能切回纯回答模式。`);
    }

    if (this.looksLikeHomeFeedText(previousText)) {
      throw new Error(`${this.platform.name} 当前抓取到的是首页推荐内容，不是实际回答。`);
    }

    if (this.looksLikePlatformErrorText(previousText)) {
      throw new Error(`${this.platform.name} 返回环境异常，请稍后重试或重新校验账号。`);
    }

    return previousText;
  }

  async isSearching(page) {
    const snapshot = await this.readPageSnapshot(page);
    return WENXIN_SEARCH_PROGRESS_PATTERNS.some((pattern) => pattern.test(snapshot));
  }

  async isGenerating(page) {
    for (const selector of WENXIN_STOP_SELECTORS) {
      const visible = await page.locator(selector).first().isVisible().catch(() => false);
      if (visible) {
        return true;
      }
    }

    const snapshot = await this.readPageSnapshot(page);
    return WENXIN_GENERATING_PATTERNS.some((pattern) => pattern.test(snapshot));
  }

  looksLikeSearchOnlyText(text) {
    const source = String(text || "").trim();
    if (!source) {
      return false;
    }

    const lines = source.split("\n").map((line) => line.trim()).filter(Boolean);
    if (lines.length === 0) {
      return false;
    }

    return lines.every((line) => WENXIN_SEARCH_ONLY_PATTERNS.some((pattern) => pattern.test(line)));
  }

  looksLikeHomeFeedText(text) {
    const source = String(text || "").trim();
    if (!source) {
      return false;
    }

    const markerHits = WENXIN_HOME_FEED_MARKERS.filter((marker) => source.includes(marker)).length;
    return markerHits >= 3;
  }

  looksLikeLoggedOutHome(snapshot) {
    const source = String(snapshot || "");
    if (!source) {
      return false;
    }

    const hasAllLoginMarkers = WENXIN_LOGGED_OUT_MARKERS.every((marker) => source.includes(marker));
    return hasAllLoginMarkers || (source.includes("未登录") && source.includes("你需要什么帮助？"));
  }

  looksLikePlatformErrorText(text) {
    const source = String(text || "").trim();
    if (!source) {
      return false;
    }

    return WENXIN_PLATFORM_ERROR_PATTERNS.some((pattern) => pattern.test(source));
  }

  async readPageSnapshot(page) {
    return page.locator("body").innerText().catch(() => "");
  }
}
