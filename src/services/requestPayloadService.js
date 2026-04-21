import os from "node:os";
import path from "node:path";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";

const MAX_ATTACHMENTS = 6;
const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;
const MAX_REQUEST_BYTES = 40 * 1024 * 1024;
const ALLOWED_ATTACHMENT_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif"
]);

function sanitiseFilename(filename) {
  return String(filename || "attachment")
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

function parseAttachmentData(dataUrl) {
  const match = /^data:([^;]+);base64,(.+)$/.exec(String(dataUrl || ""));
  if (!match) {
    throw new Error("附件数据格式不正确。");
  }

  return {
    mimeType: match[1].toLowerCase(),
    buffer: Buffer.from(match[2], "base64")
  };
}

export async function readJsonBody(request, { maxBytes = MAX_REQUEST_BYTES } = {}) {
  const chunks = [];
  let totalBytes = 0;

  for await (const chunk of request) {
    totalBytes += chunk.length;
    if (totalBytes > maxBytes) {
      throw new Error(`请求体过大，不能超过 ${Math.floor(maxBytes / 1024 / 1024)}MB。`);
    }
    chunks.push(chunk);
  }

  if (chunks.length === 0) {
    return {};
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Error("请求体不是合法的 JSON。");
  }
}

export async function prepareAttachments(rawAttachments = []) {
  if (!Array.isArray(rawAttachments)) {
    throw new Error("attachments 必须是数组。");
  }

  if (rawAttachments.length > MAX_ATTACHMENTS) {
    throw new Error(`最多只支持上传 ${MAX_ATTACHMENTS} 个附件。`);
  }

  const requestDir = path.join(os.tmpdir(), "communit-uploads", randomUUID());
  await mkdir(requestDir, { recursive: true });

  const prepared = [];

  try {
    for (const [index, attachment] of rawAttachments.entries()) {
      const { buffer, mimeType } = parseAttachmentData(attachment?.data);

      if (!ALLOWED_ATTACHMENT_TYPES.has(mimeType)) {
        throw new Error(`暂不支持的附件类型：${mimeType}`);
      }

      if (buffer.length > MAX_ATTACHMENT_BYTES) {
        throw new Error(
          `${attachment?.name || `附件 ${index + 1}`} 超过 ${Math.floor(
            MAX_ATTACHMENT_BYTES / 1024 / 1024
          )}MB 限制。`
        );
      }

      const safeName = sanitiseFilename(attachment?.name || `attachment-${index + 1}`);
      const outputPath = path.join(requestDir, `${String(index + 1).padStart(2, "0")}-${safeName}`);

      await writeFile(outputPath, buffer);

      prepared.push({
        name: safeName,
        mimeType,
        size: buffer.length,
        path: outputPath
      });
    }

    return {
      attachments: prepared,
      async cleanup() {
        await rm(requestDir, { recursive: true, force: true });
      }
    };
  } catch (error) {
    await rm(requestDir, { recursive: true, force: true });
    throw error;
  }
}
