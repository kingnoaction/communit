import { getResolvedPlatforms } from "../config/platforms.js";
import { MockAdapter } from "../adapters/mockAdapter.js";
import { BrowserAdapter } from "../adapters/browserAdapter.js";
import { DeepSeekAdapter } from "../adapters/deepseekAdapter.js";
import { DoubaoAdapter } from "../adapters/doubaoAdapter.js";
import { WenxinAdapter } from "../adapters/wenxinAdapter.js";

const platformAuthState = new Map();

function createAdapter(platform) {
  if (platform.mode === "browser" && platform.id === "deepseek") {
    return new DeepSeekAdapter(platform);
  }

  if (platform.mode === "browser" && platform.id === "doubao") {
    return new DoubaoAdapter(platform);
  }

  if (platform.mode === "browser" && platform.id === "wenxin") {
    return new WenxinAdapter(platform);
  }

  if (platform.mode === "browser") {
    return new BrowserAdapter(platform);
  }

  return new MockAdapter(platform);
}

function defaultAuthState(platform, adapter) {
  if (platform.mode === "mock") {
    return {
      authStatus: "ready",
      authMessage: "当前平台运行在 mock 模式，无需登录。"
    };
  }

  if (typeof adapter.hasStoredSession === "function" && adapter.hasStoredSession()) {
    return {
      authStatus: "saved",
      authMessage: "检测到本地会话，请点击“登录 / 校验账号”确认当前登录状态。"
    };
  }

  return {
    authStatus: "login_required",
    authMessage: "尚未保存账号会话，请先点击“登录 / 校验账号”。"
  };
}

function enrichPlatform(platform) {
  const adapter = createAdapter(platform);
  const authState = platformAuthState.get(platform.id) || defaultAuthState(platform, adapter);

  if (!platformAuthState.has(platform.id)) {
    platformAuthState.set(platform.id, authState);
  }

  return {
    ...platform,
    authStatus: authState.authStatus,
    authMessage: authState.authMessage
  };
}

export function listPlatformsWithAuth() {
  return getResolvedPlatforms().map((platform) => enrichPlatform(platform));
}

export function getPlatformWithAuth(platformId) {
  return listPlatformsWithAuth().find((platform) => platform.id === platformId) || null;
}

export async function authenticatePlatform(platformId, { interactive = true } = {}) {
  const platform = getPlatformWithAuth(platformId);
  if (!platform) {
    throw new Error(`未找到平台：${platformId}`);
  }

  if (platform.mode === "mock") {
    const result = {
      authStatus: "ready",
      authMessage: "当前平台运行在 mock 模式，无需登录。"
    };
    platformAuthState.set(platform.id, result);
    return { ...platform, ...result };
  }

  platformAuthState.set(platform.id, {
    authStatus: "checking",
    authMessage: interactive
      ? `请在打开的浏览器窗口中完成 ${platform.name} 登录，成功后会自动保存会话。`
      : `正在校验 ${platform.name} 账号状态...`
  });

  const adapter = createAdapter(platform);

  if (interactive && platform.authStatus === "saved") {
    const silentResult = await adapter.ensureSessionReady({ interactive: false });
    if (silentResult.ready) {
      const silentAuthState = {
        authStatus: silentResult.status,
        authMessage: silentResult.message
      };

      platformAuthState.set(platform.id, silentAuthState);
      return {
        ...platform,
        ...silentAuthState
      };
    }
  }

  const result = await adapter.ensureSessionReady({ interactive });
  const authState = {
    authStatus: result.status,
    authMessage: result.message
  };

  platformAuthState.set(platform.id, authState);
  return {
    ...platform,
    ...authState
  };
}

export function getReadyPlatforms(platformIds = []) {
  const targets = listPlatformsWithAuth().filter((platform) => {
    if (!platformIds.length) {
      return true;
    }

    return platformIds.includes(platform.id);
  });

  const readyPlatforms = [];
  const blockedPlatforms = [];

  for (const platform of targets) {
    if (platform.mode === "mock" || platform.authStatus === "ready") {
      readyPlatforms.push(platform);
    } else {
      blockedPlatforms.push(platform);
    }
  }

  return {
    readyPlatforms,
    blockedPlatforms
  };
}
