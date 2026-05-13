import path from "node:path";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BaseAdapter } from "./baseAdapter.js";
import { PLAYWRIGHT_HEADLESS } from "../config/platforms.js";

const DEFAULT_PROMPT_SELECTORS = [
  "textarea",
  "[contenteditable='true']",
  "input[type='text']"
];

const DEFAULT_OUTPUT_SELECTORS = ["main", "body"];
const DEFAULT_FILE_INPUT_SELECTORS = ["input[type='file']"];
const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

const BACKGROUND_WINDOW_ARGS = ["--start-minimized", "--window-position=-32000,-32000"];

const GENERIC_UI_NOISE_LINES = new Set([
  "复制",
  "复制内容",
  "分享",
  "重试",
  "重答",
  "重新生成",
  "重新回答",
  "继续追问",
  "编辑",
  "删除",
  "点赞",
  "点踩",
  "展开",
  "收起",
  "查看全部",
  "停止生成",
  "发送",
  "上传图片",
  "上传文件",
  "添加附件",
  "切换模型",
  "联网搜索",
  "全网搜索",
  "搜索",
  "全部",
  "全选"
]);

const GENERIC_UI_NOISE_PATTERNS = [
  /^已深度思考.*$/u,
  /^思考完成.*$/u,
  /^思考用时.*$/u,
  /^搜索\s*\d+\s*个网页.*$/u,
  /^继续追问[:：]?.*$/u,
  /^开始(全网|联网)?搜索.*$/u,
  /^正在(全网|联网)?搜索.*$/u,
  /^(复制|分享|重试|重答|重新生成|重新回答|编辑|删除|点赞|点踩|展开|收起|停止生成)\s*\d*$/u,
  /^(上传|添加)(图片|文件|附件).*$/u
];

export class BrowserAdapter extends BaseAdapter {
  promptSelectorCandidates() {
    return this.selectorCandidates(this.platform.promptSelectors, DEFAULT_PROMPT_SELECTORS);
  }

  outputSelectorCandidates() {
    return this.selectorCandidates(this.platform.outputSelectors, DEFAULT_OUTPUT_SELECTORS);
  }

  authTimeoutMs(interactive) {
    if (interactive && this.platform.interactiveAuthTimeoutMs) {
      return this.platform.interactiveAuthTimeoutMs;
    }

    return interactive ? 180000 : 12000;
  }

  async afterPageLoad() {}

  async preparePromptEnvironment() {}

  finaliseResponseText(rawText, options = {}) {
    return this.normaliseResponseText(rawText, options);
  }

  backgroundHeadless() {
    return true;
  }

  async run({ prompt, attachments = [], onEvent, signal, background = false }) {
    if (!this.platform.url) {
      throw new Error(`${this.platform.name} 缺少访问地址配置。`);
    }

    this.emitStage(
      onEvent,
      "launching",
      background
        ? `${this.platform.name} 会话已启动，正在后台打开网页。`
        : `${this.platform.name} 会话已启动，正在打开网页。`,
      { background }
    );

    const { context, page } = await this.launchPersistentSession({
      background,
      interactive: !background
    });

    try {
      await page.goto(this.platform.url, {
        waitUntil: "domcontentloaded",
        timeout: 60000
      });

      await this.afterPageLoad(page, {
        onEvent,
        prompt,
        background
      });

      const blockedMessage = await this.detectBlockedState(page);
      if (blockedMessage) {
        throw new Error(blockedMessage);
      }

      this.emitStage(onEvent, "preparing", `${this.platform.name} 页面已就绪，正在准备提问。`, {
        background
      });

      const promptSelector = await this.waitForAnySelector(page, this.promptSelectorCandidates(), 30000);
      const outputSelectors = this.outputSelectorCandidates();
      const initialText = await this.readLatestText(page, outputSelectors, { prompt });

      await this.preparePromptEnvironment(page, {
        prompt,
        onEvent,
        signal,
        promptSelector,
        background
      });

      await this.attachFiles(page, attachments, onEvent, { background });
      await this.fillPrompt(page, promptSelector, prompt);
      await this.submitPrompt(page, promptSelector);

      this.emitStage(
        onEvent,
        "answering",
        background ? `${this.platform.name} 正在后台生成回答。` : `${this.platform.name} 正在生成回答。`,
        { background }
      );

      const fullText = await this.streamLatestText({
        page,
        selectors: outputSelectors,
        onEvent,
        signal,
        prompt,
        initialText
      });

      const finalText = this.finaliseResponseText(fullText, {
        prompt,
        initialText
      });

      this.emitStage(onEvent, "finalizing", `${this.platform.name} 正在整理最终内容。`, {
        background
      });
      this.emit(onEvent, "complete", {
        stage: "complete",
        text: finalText
      });
    } finally {
      await context.close();
    }
  }

  async ensureSessionReady({ interactive = false, timeoutMs } = {}) {
    if (!this.platform.url) {
      return {
        ready: false,
        status: "failed",
        message: `${this.platform.name} 缺少访问地址配置。`
      };
    }

    const effectiveTimeoutMs = timeoutMs ?? this.authTimeoutMs(interactive);
    const { context, page } = await this.launchPersistentSession({
      interactive,
      background: !interactive
    });

    try {
      await page.goto(this.platform.url, {
        waitUntil: "domcontentloaded",
        timeout: 60000
      });

      await this.afterPageLoad(page, {
        interactive
      });

      const initialState = await this.readSessionState(page);
      if (initialState.ready) {
        return {
          ready: true,
          status: "ready",
          message: `${this.platform.name} 已登录，账号会话可用。`
        };
      }

      if (!interactive) {
        return {
          ready: false,
          status: "login_required",
          message:
            initialState.blockedMessage || `${this.platform.name} 尚未完成登录，请先点击“登录 / 校验账号”。`
        };
      }

      await this.openLoginIfNeeded(page);

      const waitedState = await this.waitForSessionReady(page, effectiveTimeoutMs);
      if (waitedState.ready) {
        return {
          ready: true,
          status: "ready",
          message: `${this.platform.name} 已登录，账号会话可用。`
        };
      }

      return {
        ready: false,
        status: "login_required",
        message:
          waitedState.blockedMessage ||
          `请在打开的浏览器窗口中完成 ${this.platform.name} 登录，成功后会自动保存会话。`
      };
    } catch (error) {
      return {
        ready: false,
        status: "failed",
        message: error instanceof Error ? error.message : "未知错误"
      };
    } finally {
      await context.close();
    }
  }

  async readSessionState(page) {
    const promptSelector = await this.findSelector(page, this.promptSelectorCandidates(), {
      timeoutMs: 1500,
      visibleOnly: true
    });
    const blockedMessage = await this.detectBlockedState(page);

    return {
      promptSelector,
      blockedMessage,
      ready: Boolean(promptSelector && !blockedMessage)
    };
  }

  async waitForSessionReady(page, timeoutMs) {
    const startedAt = Date.now();
    let lastBlockedMessage = "";

    while (Date.now() - startedAt < timeoutMs) {
      const state = await this.readSessionState(page);
      if (state.ready) {
        return state;
      }

      lastBlockedMessage = state.blockedMessage || lastBlockedMessage;
      await page.waitForTimeout(1000);
    }

    return {
      ready: false,
      blockedMessage: lastBlockedMessage || `${this.platform.name} 登录等待超时，请确认是否已经完成登录。`
    };
  }

  async openLoginIfNeeded(page) {
    const blockedMessage = await this.detectBlockedState(page);
    if (!blockedMessage) {
      return;
    }

    const triggerSelectors = this.selectorCandidates(this.platform.loginTriggerSelectors);
    if (triggerSelectors.length === 0) {
      return;
    }

    const clicked = await this.clickFirstVisible(page, triggerSelectors);
    if (clicked) {
      await page.waitForTimeout(1200);
    }
  }

  async detectBlockedState(page) {
    const url = page.url();
    const title = await page.title().catch(() => "");
    const bodyText = await page.locator("body").innerText().catch(() => "");
    const snapshot = `${url}\n${title}\n${bodyText}`.slice(0, 4000);

    if (this.platform.loginUrlPatterns?.some((pattern) => url.includes(pattern))) {
      return this.platform.loginRequiredMessage || `${this.platform.name} 当前未登录。`;
    }

    for (const selector of this.platform.loginIndicatorSelectors || []) {
      const locator = page.locator(selector).first();
      const visible = await locator.isVisible().catch(() => false);
      if (visible) {
        return this.platform.loginRequiredMessage || `${this.platform.name} 当前未登录。`;
      }
    }

    if (
      this.platform.loginTextPatterns?.some((pattern) =>
        snapshot.toLowerCase().includes(String(pattern).toLowerCase())
      )
    ) {
      return this.platform.loginRequiredMessage || `${this.platform.name} 当前未登录。`;
    }

    return "";
  }

  async loadPlaywright() {
    try {
      return await import("playwright");
    } catch {
      throw new Error("未安装 Playwright，请先执行 `npm install playwright`。");
    }
  }

  selectorCandidates(...groups) {
    return groups.flat().filter(Boolean);
  }

  resolveUserDataDir() {
    return path.resolve(PROJECT_ROOT, this.platform.userDataDir || `.sessions/${this.platform.id}`);
  }

  hasStoredSession() {
    const userDataDir = this.resolveUserDataDir();

    if (!existsSync(userDataDir)) {
      return false;
    }

    try {
      return readdirSync(userDataDir).length > 0;
    } catch {
      return false;
    }
  }

  resolveHeadlessMode({ interactive = false, background = false, headless } = {}) {
    if (typeof headless === "boolean") {
      return headless;
    }

    if (interactive) {
      return false;
    }

    if (background) {
      return this.backgroundHeadless();
    }

    return PLAYWRIGHT_HEADLESS;
  }

  backgroundLaunchArgs() {
    return BACKGROUND_WINDOW_ARGS;
  }

  async launchPersistentSession({ headless, interactive = false, background = false } = {}) {
    const playwright = await this.loadPlaywright();
    const userDataDir = this.resolveUserDataDir();
    const effectiveHeadless = this.resolveHeadlessMode({
      headless,
      interactive,
      background
    });

    mkdirSync(userDataDir, { recursive: true });

    const launchArgs = [...(this.platform.launchArgs || [])];
    if (background && !effectiveHeadless) {
      launchArgs.push(...this.backgroundLaunchArgs());
    }

    const context = await playwright.chromium.launchPersistentContext(userDataDir, {
      channel: this.platform.browserChannel || undefined,
      headless: effectiveHeadless,
      ignoreDefaultArgs: this.platform.ignoreDefaultArgs?.length
        ? this.platform.ignoreDefaultArgs
        : undefined,
      args: launchArgs.length > 0 ? launchArgs : undefined,
      locale: this.platform.browserLocale || undefined,
      userAgent: this.platform.browserUserAgent || undefined,
      viewport: {
        width: 1440,
        height: 960
      }
    });

    const page = context.pages()[0] || (await context.newPage());
    if (interactive && !effectiveHeadless) {
      await page.bringToFront().catch(() => {});
    }

    return { context, page };
  }

  async findSelector(
    page,
    selectors,
    { timeoutMs = 120000, visibleOnly = true, enabledOnly = false } = {}
  ) {
    const startedAt = Date.now();

    while (Date.now() - startedAt < timeoutMs) {
      for (const selector of selectors) {
        const locator = page.locator(selector).first();
        const count = await locator.count().catch(() => 0);

        if (count === 0) {
          continue;
        }

        if (visibleOnly && !(await locator.isVisible().catch(() => false))) {
          continue;
        }

        if (enabledOnly && !(await locator.isEnabled().catch(() => false))) {
          continue;
        }

        return selector;
      }

      await page.waitForTimeout(400);
    }

    return null;
  }

  async waitForAnySelector(page, selectors, timeoutMs = 120000) {
    const selector = await this.findSelector(page, selectors, { timeoutMs, visibleOnly: true });
    if (selector) {
      return selector;
    }

    throw new Error(`${this.platform.name} 没有找到可用输入框，请先确认已经登录成功。`);
  }

  async clickFirstVisible(page, selectors) {
    for (const selector of selectors) {
      const locator = page.locator(selector).first();
      const count = await locator.count().catch(() => 0);

      if (count === 0) {
        continue;
      }

      if (await locator.isVisible().catch(() => false)) {
        await locator.click({ force: true });
        return true;
      }
    }

    return false;
  }

  async attachFiles(page, attachments, onEvent, { background = false } = {}) {
    if (!attachments?.length) {
      return;
    }

    const attachButtonSelectors = this.selectorCandidates(this.platform.attachButtonSelectors);
    const fileInputSelectors = this.selectorCandidates(
      this.platform.fileInputSelectors,
      DEFAULT_FILE_INPUT_SELECTORS
    );

    let fileInputSelector = await this.findSelector(page, fileInputSelectors, {
      timeoutMs: 2500,
      visibleOnly: false
    });

    if (!fileInputSelector && attachButtonSelectors.length > 0) {
      await this.clickFirstVisible(page, attachButtonSelectors);
      fileInputSelector = await this.findSelector(page, fileInputSelectors, {
        timeoutMs: 8000,
        visibleOnly: false
      });
    }

    if (!fileInputSelector) {
      throw new Error(`${this.platform.name} 当前页面没有可用的文件上传控件。`);
    }

    await page
      .locator(fileInputSelector)
      .first()
      .setInputFiles(attachments.map((attachment) => attachment.path));

    await this.waitForAttachmentReady(page, attachments.length);

    this.emitStage(onEvent, "preparing", `${this.platform.name} 已附加 ${attachments.length} 个文件。`, {
      background
    });
  }

  async waitForAttachmentReady(page, attachmentCount) {
    const readySelectors = this.selectorCandidates(this.platform.attachmentReadySelectors);

    if (readySelectors.length > 0) {
      const selector = await this.findSelector(page, readySelectors, {
        timeoutMs: 10000,
        visibleOnly: false
      });

      if (selector) {
        await page.waitForTimeout(Math.max(800, attachmentCount * 500));
        return;
      }
    }

    await page.waitForTimeout(Math.max(1600, attachmentCount * 900));
  }

  async fillPrompt(page, selector, prompt) {
    const locator = page.locator(selector).first();
    await locator.click();

    const tagName = await locator.evaluate((node) => node.tagName.toLowerCase());
    if (tagName === "textarea" || tagName === "input") {
      await locator.fill(prompt);
      return;
    }

    await locator.press(`${process.platform === "darwin" ? "Meta" : "Control"}+A`).catch(() => {});
    await locator.press("Backspace").catch(() => {});
    await locator.type(prompt, { delay: 12 });
  }

  async submitPrompt(page, promptSelector) {
    const sendSelectors = this.selectorCandidates(this.platform.sendSelectors);
    await page.waitForTimeout(300);

    if (sendSelectors.length > 0) {
      const sendSelector = await this.findSelector(page, sendSelectors, {
        timeoutMs: 5000,
        visibleOnly: true,
        enabledOnly: true
      });

      if (sendSelector) {
        await page.locator(sendSelector).first().click();
        return;
      }
    }

    await page.locator(promptSelector).first().press("Enter");
  }

  normaliseResponseText(rawText, { prompt = "", initialText = "" } = {}) {
    let text = String(rawText || "")
      .replace(/\r\n/g, "\n")
      .replace(/\u200b/g, "")
      .replace(/[ \t]+\n/g, "\n")
      .trim();

    if (!text) {
      return "";
    }

    if (initialText && text.startsWith(initialText)) {
      text = text.slice(initialText.length).trim();
    }

    const promptText = String(prompt || "").trim();
    if (promptText) {
      const escapedPrompt = promptText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      text = text.replace(new RegExp(`^${escapedPrompt}\\s*`, "u"), "").trim();
    }

    const seenLongLines = new Set();
    const lines = text
      .split("\n")
      .map((line) => line.trimEnd())
      .filter((line, index, source) => {
        if (index === 0) {
          return true;
        }

        return !(line && line === source[index - 1]);
      });

    const filteredLines = lines.filter((line, index) => {
      const compact = line.trim();
      if (!compact) {
        return true;
      }

      if (promptText && compact === promptText) {
        return false;
      }

      if (index === 0 && this.isPlatformLabelLine(compact)) {
        return false;
      }

      if (this.isUiNoiseLine(compact)) {
        return false;
      }

      if (compact.length >= 8) {
        const key = compact.toLowerCase();
        if (seenLongLines.has(key)) {
          return false;
        }
        seenLongLines.add(key);
      }

      return true;
    });

    return filteredLines
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  isPlatformLabelLine(line) {
    const labels = [this.platform.name, this.platform.modelLabel, this.platform.providerLabel]
      .filter(Boolean)
      .map((item) => String(item).trim());

    return labels.includes(line);
  }

  isUiNoiseLine(line) {
    if (!line) {
      return false;
    }

    if (GENERIC_UI_NOISE_LINES.has(line)) {
      return true;
    }

    return GENERIC_UI_NOISE_PATTERNS.some((pattern) => pattern.test(line));
  }

  async readLatestText(page, selectors, { prompt = "", initialText = "" } = {}) {
    for (const selector of selectors) {
      const locator = page.locator(selector);
      const count = await locator.count().catch(() => 0);

      if (count === 0) {
        continue;
      }

      const startIndex = Math.max(0, count - 3);
      for (let index = count - 1; index >= startIndex; index -= 1) {
        const rawText = await locator.nth(index).innerText().catch(() => "");
        const text = this.normaliseResponseText(rawText, { prompt, initialText });
        if (text) {
          return text;
        }
      }
    }

    return "";
  }

  async streamLatestText({
    page,
    selectors,
    onEvent,
    signal,
    prompt,
    initialText = "",
    timeoutMs = 180000,
    pollIntervalMs = 1000,
    stablePollCount = 4
  }) {
    let previousText = initialText;
    let stableCount = 0;
    const startedAt = Date.now();

    while (Date.now() - startedAt < timeoutMs) {
      if (signal?.aborted) {
        throw new Error("请求已取消。");
      }

      const currentText = await this.readLatestText(page, selectors, {
        prompt,
        initialText
      });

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
}
