const DEFAULT_PLATFORM_MODE = "mock";
const DEFAULT_DEEPSEEK_URL = "https://chat.deepseek.com/";
const DEFAULT_QIANWEN_URL = "https://www.qianwen.com/";
const DEFAULT_DOUBAO_URL = "https://www.doubao.com/chat/";
const DEFAULT_WENXIN_URL = "https://yiyan.baidu.com/";
const DEFAULT_STRENGTH_ORDER = ["deepseek", "qianwen", "doubao", "wenxin"];

function readEnv(name, fallback = "") {
  const value = process.env[name];
  return typeof value === "string" ? value.trim() : fallback;
}

function parseList(rawValue) {
  return String(rawValue || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function parsePlatformList(rawValue) {
  return new Set(parseList(rawValue).map((item) => item.toLowerCase()));
}

function parsePlatformOrder(rawValue) {
  const seen = new Set();

  return parseList(rawValue)
    .map((item) => item.toLowerCase())
    .filter((item) => {
      if (seen.has(item)) {
        return false;
      }

      seen.add(item);
      return true;
    });
}

function resolveSelectors(envValue, defaults = []) {
  return [...parseList(envValue), ...defaults].filter(Boolean);
}

function resolveStrengthRank(platformId, strengthOrder) {
  const index = strengthOrder.indexOf(platformId);
  return index === -1 ? strengthOrder.length + 1 : index + 1;
}

const strengthOrder = parsePlatformOrder(
  readEnv("PLATFORM_STRENGTH_ORDER", DEFAULT_STRENGTH_ORDER.join(","))
);
const orderedStrengthIds = strengthOrder.concat(
  DEFAULT_STRENGTH_ORDER.filter((id) => !strengthOrder.includes(id))
);

export const PLATFORM_MODE = readEnv("PLATFORM_MODE", DEFAULT_PLATFORM_MODE);
export const SERVER_PORT = Number(readEnv("PORT", "3107"));
export const PLAYWRIGHT_HEADLESS = readEnv("PLAYWRIGHT_HEADLESS", "true") !== "false";
export const SESSION_ROOT_DIR = readEnv("SESSION_ROOT_DIR", ".sessions");
export const BROWSER_PLATFORMS = parsePlatformList(
  readEnv("BROWSER_PLATFORMS", PLATFORM_MODE === "browser" ? "all" : "")
);
export const PLATFORM_STRENGTH_ORDER = orderedStrengthIds;

export function resolvePlatformMode(platformId) {
  if (PLATFORM_MODE !== "browser") {
    return "mock";
  }

  if (BROWSER_PLATFORMS.has("all") || BROWSER_PLATFORMS.has(platformId)) {
    return "browser";
  }

  return "mock";
}

const BASE_PLATFORM_CONFIGS = [
  {
    id: "deepseek",
    name: "DeepSeek",
    modelLabel: process.env.DEEPSEEK_MODEL_LABEL || "DeepSeek",
    providerLabel: "深度求索",
    iconUrl:
      process.env.DEEPSEEK_ICON_URL || "https://fe-static.deepseek.com/chat/favicon.svg",
    themeColor: process.env.DEEPSEEK_THEME_COLOR || "#4d6bfe",
    url: process.env.DEEPSEEK_URL || DEFAULT_DEEPSEEK_URL,
    browserLocale: process.env.DEEPSEEK_BROWSER_LOCALE || "zh-CN",
    promptSelectors: resolveSelectors(process.env.DEEPSEEK_PROMPT_SELECTOR, [
      "textarea[placeholder*='DeepSeek']",
      "textarea[placeholder*='message' i]",
      "textarea"
    ]),
    sendSelectors: resolveSelectors(process.env.DEEPSEEK_SEND_SELECTOR, [
      "button[aria-label*='发送']",
      "button[aria-label*='send' i]",
      "button[type='submit']"
    ]),
    outputSelectors: resolveSelectors(process.env.DEEPSEEK_OUTPUT_SELECTOR, [
      ".ds-markdown",
      ".ds-message .ds-markdown",
      "[data-testid='assistant-message']",
      "[data-testid='message-content']",
      "main"
    ]),
    attachButtonSelectors: resolveSelectors(process.env.DEEPSEEK_ATTACH_BUTTON_SELECTOR, [
      "button[aria-label*='附件']",
      "button[aria-label*='上传']",
      "button[aria-label*='图片']"
    ]),
    fileInputSelectors: resolveSelectors(process.env.DEEPSEEK_FILE_INPUT_SELECTOR, [
      "input[type='file']"
    ]),
    attachmentReadySelectors: resolveSelectors(process.env.DEEPSEEK_ATTACHMENT_READY_SELECTOR, [
      "[class*='upload']",
      "[class*='attachment']",
      "[class*='file']"
    ]),
    loginIndicatorSelectors: resolveSelectors(process.env.DEEPSEEK_LOGIN_SELECTOR, [
      "button:has-text('登录')",
      "button:has-text('微信扫码登录')"
    ]),
    loginTriggerSelectors: resolveSelectors(process.env.DEEPSEEK_LOGIN_TRIGGER_SELECTOR, [
      "button:has-text('登录')",
      "button:has-text('微信扫码登录')"
    ]),
    loginTextPatterns: resolveSelectors(process.env.DEEPSEEK_LOGIN_TEXT, [
      "发送验证码",
      "微信扫码登录",
      "注册登录即代表已阅读并同意"
    ]),
    loginUrlPatterns: resolveSelectors(process.env.DEEPSEEK_LOGIN_URL, ["/sign_in"]),
    loginRequiredMessage:
      process.env.DEEPSEEK_LOGIN_MESSAGE || "DeepSeek 当前未登录，请先在浏览器中完成登录并保存会话。",
    userDataDir: process.env.DEEPSEEK_USER_DATA_DIR || `${SESSION_ROOT_DIR}/deepseek`,
    supportsAttachments: true,
    interactiveAuthTimeoutMs: Number(process.env.DEEPSEEK_AUTH_TIMEOUT_MS || 180000)
  },
  {
    id: "qianwen",
    name: "千问",
    modelLabel: process.env.QIANWEN_MODEL_LABEL || "Qwen3.5-千问",
    providerLabel: "阿里通义",
    iconUrl:
      process.env.QIANWEN_ICON_URL ||
      "https://img.alicdn.com/imgextra/i4/O1CN01uar8u91DHWktnF2fl_!!6000000000191-2-tps-110-110.png",
    themeColor: process.env.QIANWEN_THEME_COLOR || "#ff8a00",
    url: process.env.QIANWEN_URL || DEFAULT_QIANWEN_URL,
    browserLocale: process.env.QIANWEN_BROWSER_LOCALE || "zh-CN",
    promptSelectors: resolveSelectors(process.env.QIANWEN_PROMPT_SELECTOR, [
      "[contenteditable='true'][role='textbox']",
      "[contenteditable='true']",
      "textarea"
    ]),
    sendSelectors: resolveSelectors(process.env.QIANWEN_SEND_SELECTOR, [
      "button[aria-label='发送消息']",
      "button[aria-label*='发送']",
      "button[type='submit']"
    ]),
    outputSelectors: resolveSelectors(process.env.QIANWEN_OUTPUT_SELECTOR, [
      "[class*='markdown']",
      "[class*='message']",
      "body"
    ]),
    attachButtonSelectors: resolveSelectors(process.env.QIANWEN_ATTACH_BUTTON_SELECTOR, [
      "button[aria-label='添加附件']",
      "button[aria-label*='附件']",
      "button[aria-label*='上传']"
    ]),
    fileInputSelectors: resolveSelectors(process.env.QIANWEN_FILE_INPUT_SELECTOR, [
      "input[type='file']"
    ]),
    attachmentReadySelectors: resolveSelectors(process.env.QIANWEN_ATTACHMENT_READY_SELECTOR, [
      "[class*='attachment']",
      "[class*='upload']",
      "[class*='file']"
    ]),
    loginIndicatorSelectors: resolveSelectors(process.env.QIANWEN_LOGIN_SELECTOR, [
      "button:has-text('登录')"
    ]),
    loginTriggerSelectors: resolveSelectors(process.env.QIANWEN_LOGIN_TRIGGER_SELECTOR, [
      "button:has-text('登录')"
    ]),
    loginTextPatterns: resolveSelectors(process.env.QIANWEN_LOGIN_TEXT, [
      "登录可同步历史对话，解锁更多功能"
    ]),
    loginUrlPatterns: resolveSelectors(process.env.QIANWEN_LOGIN_URL, []),
    loginRequiredMessage:
      process.env.QIANWEN_LOGIN_MESSAGE || "千问当前未登录，请先在浏览器中登录后再校验账号。",
    userDataDir: process.env.QIANWEN_USER_DATA_DIR || `${SESSION_ROOT_DIR}/qianwen`,
    supportsAttachments: true,
    interactiveAuthTimeoutMs: Number(process.env.QIANWEN_AUTH_TIMEOUT_MS || 180000)
  },
  {
    id: "doubao",
    name: "豆包",
    modelLabel: process.env.DOUBAO_MODEL_LABEL || "豆包",
    providerLabel: "字节跳动",
    iconUrl:
      process.env.DOUBAO_ICON_URL ||
      "https://lf-flow-web-cdn.doubao.com/obj/flow-doubao/doubao/web/doubao_avatar.png",
    themeColor: process.env.DOUBAO_THEME_COLOR || "#22a06b",
    url: process.env.DOUBAO_URL || DEFAULT_DOUBAO_URL,
    browserLocale: process.env.DOUBAO_BROWSER_LOCALE || "zh-CN",
    promptSelectors: resolveSelectors(process.env.DOUBAO_PROMPT_SELECTOR, [
      "textarea[placeholder='发消息...']",
      "textarea.semi-input-textarea",
      "textarea",
      "[contenteditable='true']"
    ]),
    sendSelectors: resolveSelectors(process.env.DOUBAO_SEND_SELECTOR, [
      "button[aria-label*='发送']",
      "button:has-text('发送')",
      "button[type='submit']"
    ]),
    outputSelectors: resolveSelectors(process.env.DOUBAO_OUTPUT_SELECTOR, [
      "[class*='answer']",
      "[class*='response']",
      "[class*='markdown']",
      "[class*='assistant']",
      "[class*='rich-text']"
    ]),
    attachButtonSelectors: resolveSelectors(process.env.DOUBAO_ATTACH_BUTTON_SELECTOR, []),
    fileInputSelectors: resolveSelectors(process.env.DOUBAO_FILE_INPUT_SELECTOR, []),
    attachmentReadySelectors: resolveSelectors(process.env.DOUBAO_ATTACHMENT_READY_SELECTOR, []),
    loginIndicatorSelectors: resolveSelectors(process.env.DOUBAO_LOGIN_SELECTOR, [
      "button:has-text('登录')"
    ]),
    loginTriggerSelectors: resolveSelectors(process.env.DOUBAO_LOGIN_TRIGGER_SELECTOR, [
      "button:has-text('登录')"
    ]),
    loginTextPatterns: resolveSelectors(process.env.DOUBAO_LOGIN_TEXT, []),
    loginUrlPatterns: resolveSelectors(process.env.DOUBAO_LOGIN_URL, []),
    loginRequiredMessage:
      process.env.DOUBAO_LOGIN_MESSAGE || "豆包当前未登录，请先在浏览器中完成登录。",
    userDataDir: process.env.DOUBAO_USER_DATA_DIR || `${SESSION_ROOT_DIR}/doubao`,
    supportsAttachments: false,
    interactiveAuthTimeoutMs: Number(process.env.DOUBAO_AUTH_TIMEOUT_MS || 180000)
  },
  {
    id: "wenxin",
    name: "文心一言",
    modelLabel: process.env.WENXIN_MODEL_LABEL || "文心 4.5 Turbo",
    providerLabel: "百度",
    iconUrl:
      process.env.WENXIN_ICON_URL || "https://eb-static.cdn.bcebos.com/logo/favicon.ico",
    themeColor: process.env.WENXIN_THEME_COLOR || "#5b6cff",
    url: process.env.WENXIN_URL || DEFAULT_WENXIN_URL,
    browserLocale: process.env.WENXIN_BROWSER_LOCALE || "zh-CN",
    promptSelectors: resolveSelectors(process.env.WENXIN_PROMPT_SELECTOR, [
      "[contenteditable='true'][role='textbox']",
      "[contenteditable='true']",
      "textarea"
    ]),
    sendSelectors: resolveSelectors(process.env.WENXIN_SEND_SELECTOR, [
      "button[aria-label*='发送']",
      "button:has-text('发送')",
      "button[type='submit']"
    ]),
    outputSelectors: resolveSelectors(process.env.WENXIN_OUTPUT_SELECTOR, [
      "[class*='markdown']",
      "[class*='message']",
      "[class*='answer']",
      "main",
      "body"
    ]),
    attachButtonSelectors: resolveSelectors(process.env.WENXIN_ATTACH_BUTTON_SELECTOR, []),
    fileInputSelectors: resolveSelectors(process.env.WENXIN_FILE_INPUT_SELECTOR, []),
    attachmentReadySelectors: resolveSelectors(process.env.WENXIN_ATTACHMENT_READY_SELECTOR, []),
    loginIndicatorSelectors: resolveSelectors(process.env.WENXIN_LOGIN_SELECTOR, [
      "button:has-text('登录')",
      "text=未登录"
    ]),
    loginTriggerSelectors: resolveSelectors(process.env.WENXIN_LOGIN_TRIGGER_SELECTOR, [
      "button:has-text('登录')"
    ]),
    loginTextPatterns: resolveSelectors(process.env.WENXIN_LOGIN_TEXT, [
      "未登录",
      "百度账号",
      "手机号",
      "验证码"
    ]),
    loginUrlPatterns: resolveSelectors(process.env.WENXIN_LOGIN_URL, []),
    loginRequiredMessage:
      process.env.WENXIN_LOGIN_MESSAGE || "文心一言当前未登录，请先在浏览器中完成登录。",
    userDataDir: process.env.WENXIN_USER_DATA_DIR || `${SESSION_ROOT_DIR}/wenxin`,
    supportsAttachments: false,
    interactiveAuthTimeoutMs: Number(process.env.WENXIN_AUTH_TIMEOUT_MS || 180000)
  }
];

export const PLATFORM_CONFIGS = BASE_PLATFORM_CONFIGS.map((platform) => ({
  ...platform,
  strengthRank: resolveStrengthRank(platform.id, PLATFORM_STRENGTH_ORDER)
}));

export function getResolvedPlatforms() {
  return PLATFORM_CONFIGS.map((platform) => ({
    ...platform,
    mode: resolvePlatformMode(platform.id)
  })).sort((left, right) => left.strengthRank - right.strengthRank);
}
