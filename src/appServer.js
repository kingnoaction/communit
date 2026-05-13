import http from "node:http";
import path from "node:path";
import { createReadStream, existsSync } from "node:fs";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";
import { PLATFORM_MODE, SERVER_PORT } from "./config/platforms.js";
import { streamAggregatedResponses } from "./services/aggregateService.js";
import { prepareAttachments, readJsonBody } from "./services/requestPayloadService.js";
import {
  authenticatePlatform,
  getPlatformWithAuth,
  listPlatformsWithAuth
} from "./services/platformSessionService.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.join(__dirname, "..", "public");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8"
};

function writeJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8"
  });
  response.end(JSON.stringify(payload));
}

function serveStaticFile(requestPath, response) {
  const safePath = requestPath === "/" ? "/index.html" : requestPath;
  const targetPath = path.join(publicDir, safePath);

  if (!targetPath.startsWith(publicDir) || !existsSync(targetPath)) {
    writeJson(response, 404, { error: "资源不存在" });
    return;
  }

  response.writeHead(200, {
    "Content-Type": MIME_TYPES[extname(targetPath)] || "text/plain; charset=utf-8"
  });
  createReadStream(targetPath).pipe(response);
}

function openEventStream(response) {
  response.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive"
  });
}

async function handleStreamRequest({ prompt, rawAttachments, platformIds, request, response }) {
  if (!prompt) {
    writeJson(response, 400, { error: "prompt 不能为空" });
    return;
  }

  const prepared = await prepareAttachments(rawAttachments);
  openEventStream(response);

  const abortController = new AbortController();
  request.on("close", () => abortController.abort());

  try {
    await streamAggregatedResponses({
      prompt,
      attachments: prepared.attachments,
      platformIds,
      response,
      signal: abortController.signal
    });
  } finally {
    await prepared.cleanup();
  }
}

function readPlatformIdFromPath(pathname) {
  const match = /^\/api\/platforms\/([^/]+)\/auth$/.exec(pathname);
  return match ? decodeURIComponent(match[1]) : "";
}

export function createAppServer() {
  return http.createServer(async (request, response) => {
    const url = new URL(request.url || "/", `http://${request.headers.host}`);

    try {
      if (request.method === "GET" && url.pathname === "/api/health") {
        writeJson(response, 200, {
          ok: true,
          mode: PLATFORM_MODE
        });
        return;
      }

      if (request.method === "GET" && url.pathname === "/api/platforms") {
        writeJson(response, 200, {
          mode: PLATFORM_MODE,
          platforms: listPlatformsWithAuth().map(
            ({
              id,
              name,
              providerLabel,
              iconUrl,
              themeColor,
              url: platformUrl,
              mode,
              modelLabel,
              strengthRank,
              supportsAttachments,
              authStatus,
              authMessage
            }) => ({
              id,
              name,
              providerLabel,
              iconUrl,
              themeColor,
              configured: Boolean(platformUrl) || mode === "mock",
              mode,
              modelLabel,
              strengthRank,
              supportsAttachments,
              authStatus,
              authMessage
            })
          )
        });
        return;
      }

      if (request.method === "POST" && /^\/api\/platforms\/[^/]+\/auth$/.test(url.pathname)) {
        const platformId = readPlatformIdFromPath(url.pathname);
        const platform = getPlatformWithAuth(platformId);
        if (!platform) {
          writeJson(response, 404, { error: "平台不存在" });
          return;
        }

        const payload = await readJsonBody(request).catch(() => ({}));
        const result = await authenticatePlatform(platformId, {
          interactive: payload.interactive !== false
        });

        writeJson(response, 200, result);
        return;
      }

      if (request.method === "GET" && url.pathname === "/api/stream") {
        await handleStreamRequest({
          prompt: url.searchParams.get("prompt")?.trim(),
          rawAttachments: [],
          platformIds: [],
          request,
          response
        });
        return;
      }

      if (request.method === "POST" && url.pathname === "/api/stream") {
        const payload = await readJsonBody(request);
        await handleStreamRequest({
          prompt: String(payload.prompt || "").trim(),
          rawAttachments: payload.attachments || [],
          platformIds: Array.isArray(payload.platformIds) ? payload.platformIds : [],
          request,
          response
        });
        return;
      }

      if (request.method === "GET") {
        serveStaticFile(url.pathname, response);
        return;
      }

      writeJson(response, 405, { error: "请求方法不支持" });
    } catch (error) {
      if (!response.headersSent) {
        writeJson(response, 400, {
          error: error instanceof Error ? error.message : "未知错误"
        });
        return;
      }

      response.write(
        `event: error\ndata: ${JSON.stringify({
          type: "error",
          error: error instanceof Error ? error.message : "未知错误"
        })}\n\n`
      );
      response.end();
    }
  });
}

export async function startAppServer({ port = SERVER_PORT } = {}) {
  const server = createAppServer();

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, () => {
      server.off("error", reject);
      resolve();
    });
  });

  return server;
}
