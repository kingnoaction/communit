import { PLATFORM_MODE } from "../config/platforms.js";
import { MockAdapter } from "../adapters/mockAdapter.js";
import { BrowserAdapter } from "../adapters/browserAdapter.js";
import { DeepSeekAdapter } from "../adapters/deepseekAdapter.js";
import { DoubaoAdapter } from "../adapters/doubaoAdapter.js";
import { WenxinAdapter } from "../adapters/wenxinAdapter.js";
import { getReadyPlatforms } from "./platformSessionService.js";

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

function serialiseEvent(event, eventName = "message") {
  return `event: ${eventName}\ndata: ${JSON.stringify(event)}\n\n`;
}

export async function streamAggregatedResponses({
  prompt,
  attachments = [],
  platformIds = [],
  response,
  signal
}) {
  const { readyPlatforms, blockedPlatforms } = getReadyPlatforms(platformIds);

  response.write(
    serialiseEvent(
      {
        type: "session-start",
        prompt,
        mode: PLATFORM_MODE,
        attachments: attachments.map(({ name, mimeType, size }) => ({ name, mimeType, size })),
        platforms: readyPlatforms.map(
          ({
            id,
            name,
            iconUrl,
            themeColor,
            mode,
            modelLabel,
            strengthRank,
            supportsAttachments
          }) => ({
            id,
            name,
            iconUrl,
            themeColor,
            mode,
            modelLabel,
            strengthRank,
            supportsAttachments
          })
        )
      },
      "session"
    )
  );

  blockedPlatforms.forEach((platform) => {
    response.write(
      serialiseEvent(
        {
          platformId: platform.id,
          platformName: platform.name,
          type: "error",
          error: platform.authMessage || "请先登录并校验该平台账号。"
        },
        "error"
      )
    );
  });

  const tasks = readyPlatforms.map(async (platform) => {
    const adapter = createAdapter(platform);

    try {
      await adapter.run({
        prompt,
        attachments: platform.supportsAttachments ? attachments : [],
        background: true,
        signal,
        onEvent: (event) => {
          response.write(serialiseEvent(event, event.type));
        }
      });
    } catch (error) {
      response.write(
        serialiseEvent(
          {
            platformId: platform.id,
            platformName: platform.name,
            type: "error",
            error: error instanceof Error ? error.message : "未知错误"
          },
          "error"
        )
      );
    }
  });

  await Promise.all(tasks);
  response.write(
    serialiseEvent(
      {
        type: "session-complete"
      },
      "complete"
    )
  );
  response.end();
}
