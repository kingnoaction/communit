const platformList = document.querySelector("#platformList");
const promptInput = document.querySelector("#prompt");
const submitButton = document.querySelector("#submitButton");
const modeBadge = document.querySelector("#modeBadge");
const platformSummary = document.querySelector("#platformSummary");
const chatNote = document.querySelector("#chatNote");
const platformTemplate = document.querySelector("#platformTemplate");
const messageTemplate = document.querySelector("#messageTemplate");
const archiveTemplate = document.querySelector("#archiveTemplate");
const chatTimeline = document.querySelector("#chatTimeline");
const emptyState = document.querySelector("#emptyState");
const attachmentsInput = document.querySelector("#attachments");
const attachmentList = document.querySelector("#attachmentList");
const attachmentHint = document.querySelector("#attachmentHint");
const archiveButton = document.querySelector("#archiveButton");
const collapseAllButton = document.querySelector("#collapseAllButton");
const archiveList = document.querySelector("#archiveList");
const archiveEmpty = document.querySelector("#archiveEmpty");

const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;
const MAX_ARCHIVE_COUNT = 30;
const ARCHIVE_STORAGE_KEY = "communit.chat.archives.v2";
const PLATFORM_SELECTION_STORAGE_KEY = "communit.platform.enabled.v1";
const ALLOWED_ATTACHMENT_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif"
]);

const EXTENSION_MIME_MAP = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif"
};

const STAGE_STATUS_MAP = {
  queueing: "排队中",
  launching: "启动中",
  preparing: "准备中",
  searching: "检索中",
  answering: "生成中",
  finalizing: "整理中",
  complete: "已完成",
  error: "失败"
};

let currentAbortController = null;
let selectedFiles = [];
let currentPlatforms = [];
let currentConversation = [];
let archivedSessions = [];
let currentRunMessageMap = new Map();
let currentArchiveId = "";
const platformCardMap = new Map();
const messageStateMap = new Map();

function formatBytes(bytes) {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function resolveAttachmentType(file) {
  if (ALLOWED_ATTACHMENT_TYPES.has(file.type)) {
    return file.type;
  }

  const extension = file.name.split(".").pop()?.toLowerCase();
  return EXTENSION_MIME_MAP[extension] || "";
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function formatTextSegment(text) {
  return escapeHtml(text).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
}

function formatInline(text) {
  return String(text)
    .split(/(`[^`\n]+`)/g)
    .filter(Boolean)
    .map((segment) => {
      if (segment.startsWith("`") && segment.endsWith("`")) {
        return `<code class="formatted-inline-code">${escapeHtml(segment.slice(1, -1))}</code>`;
      }

      return formatTextSegment(segment);
    })
    .join("");
}

function formatMessageHtml(text) {
  const source = String(text || "")
    .replace(/\r\n/g, "\n")
    .replace(/\u200b/g, "")
    .trim();

  if (!source) {
    return "";
  }

  const lines = source.split("\n");
  const blocks = [];
  let index = 0;

  while (index < lines.length) {
    if (!lines[index].trim()) {
      index += 1;
      continue;
    }

    if (lines[index].startsWith("```")) {
      const codeLines = [];
      index += 1;
      while (index < lines.length && !lines[index].startsWith("```")) {
        codeLines.push(lines[index]);
        index += 1;
      }
      index += 1;
      blocks.push(`<pre class="formatted-code"><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
      continue;
    }

    if (/^>\s?/.test(lines[index].trim())) {
      const quoteLines = [];
      while (index < lines.length) {
        const current = lines[index].trim();
        if (!current || !/^>\s?/.test(current)) {
          break;
        }

        quoteLines.push(current.replace(/^>\s?/, ""));
        index += 1;
      }

      blocks.push(
        `<blockquote class="formatted-quote">${quoteLines
          .map((line) => formatInline(line))
          .join("<br />")}</blockquote>`
      );
      continue;
    }

    const bulletMatch = /^[-*•]\s+/.test(lines[index]);
    const numberMatch = /^\d+[.)、]\s+/.test(lines[index]);

    if (bulletMatch || numberMatch) {
      const items = [];
      while (index < lines.length) {
        const current = lines[index].trim();
        if (!current) {
          break;
        }

        if (bulletMatch && /^[-*•]\s+/.test(current)) {
          items.push(current.replace(/^[-*•]\s+/, ""));
          index += 1;
          continue;
        }

        if (numberMatch && /^\d+[.)、]\s+/.test(current)) {
          items.push(current.replace(/^\d+[.)、]\s+/, ""));
          index += 1;
          continue;
        }

        break;
      }

      const tag = bulletMatch ? "ul" : "ol";
      blocks.push(
        `<${tag} class="formatted-list">${items
          .map((item) => `<li>${formatInline(item)}</li>`)
          .join("")}</${tag}>`
      );
      continue;
    }

    const paragraphLines = [];
    while (index < lines.length && lines[index].trim()) {
      paragraphLines.push(lines[index].trim());
      index += 1;
    }

    const paragraph = paragraphLines.join("\n");
    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(paragraph);
    if (headingMatch) {
      blocks.push(`<h3 class="formatted-heading">${formatInline(headingMatch[2])}</h3>`);
      continue;
    }

    blocks.push(
      `<p class="formatted-paragraph">${paragraph
        .split("\n")
        .map((line) => formatInline(line))
        .join("<br />")}</p>`
    );
  }

  return blocks.join("");
}

function setMessageContent(node, text) {
  node.innerHTML = formatMessageHtml(text);
}

function getRecordDisplayContent(record) {
  return String(record.finalContent || record.content || "").trim();
}

function createMessageRecord({
  id,
  type,
  author,
  iconUrl = "",
  accent = "#5b6cff",
  status = "",
  meta = "",
  content = "",
  pendingContent = "",
  finalContent = "",
  progressMessage = "",
  collapsed = false,
  hasError = false,
  isComplete = type === "user",
  renderMode = "final-on-complete",
  stage = "idle",
  createdAt = Date.now()
}) {
  const resolvedFinalContent = finalContent || (isComplete ? content : "");

  return {
    id: id || `message-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    type,
    author,
    iconUrl,
    accent,
    status,
    meta,
    content: resolvedFinalContent || content,
    pendingContent,
    finalContent: resolvedFinalContent,
    progressMessage,
    collapsed,
    hasError,
    isComplete,
    renderMode,
    stage,
    createdAt
  };
}

function cloneMessageRecord(record) {
  return createMessageRecord(record);
}

function loadEnabledPlatformIds() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PLATFORM_SELECTION_STORAGE_KEY) || "[]");
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function saveEnabledPlatformIds() {
  const enabledIds = currentPlatforms.filter((platform) => platform.enabled !== false).map((platform) => platform.id);
  localStorage.setItem(PLATFORM_SELECTION_STORAGE_KEY, JSON.stringify(enabledIds));
}

function applyPlatformSelection(platforms) {
  const savedEnabledIds = loadEnabledPlatformIds();
  const hasSavedState = savedEnabledIds.size > 0;

  return platforms.map((platform) => ({
    ...platform,
    enabled: hasSavedState ? savedEnabledIds.has(platform.id) : true
  }));
}

function formatArchiveTime(timestamp) {
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(timestamp));
}

function buildArchiveTitle(messages) {
  const firstUserMessage = messages.find(
    (message) => message.type === "user" && String(message.content || message.finalContent || "").trim()
  );
  const source = String(
    firstUserMessage?.finalContent ||
      firstUserMessage?.content ||
      messages[0]?.finalContent ||
      messages[0]?.content ||
      "未命名会话"
  ).trim();
  const firstLine = source.split("\n").find((line) => line.trim()) || "未命名会话";
  return firstLine.length > 28 ? `${firstLine.slice(0, 28)}...` : firstLine;
}

function normaliseArchiveSession(session) {
  if (!session || !Array.isArray(session.messages)) {
    return null;
  }

  return {
    id: session.id || `archive-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title: session.title || buildArchiveTitle(session.messages),
    createdAt: session.createdAt || Date.now(),
    updatedAt: session.updatedAt || session.createdAt || Date.now(),
    messages: session.messages.map((message) => cloneMessageRecord(message))
  };
}

function saveArchivedSessions() {
  try {
    localStorage.setItem(ARCHIVE_STORAGE_KEY, JSON.stringify(archivedSessions));
  } catch (error) {
    console.error("保存归档失败", error);
  }
}

function loadArchivedSessions() {
  try {
    const raw = localStorage.getItem(ARCHIVE_STORAGE_KEY);
    if (!raw) {
      return [];
    }

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed
      .map((session) => normaliseArchiveSession(session))
      .filter(Boolean)
      .sort((left, right) => right.updatedAt - left.updatedAt);
  } catch (error) {
    console.error("读取归档失败", error);
    return [];
  }
}

function upsertCurrentArchive() {
  if (currentConversation.length === 0) {
    return;
  }

  const archivePayload = {
    id: currentArchiveId || `archive-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title: buildArchiveTitle(currentConversation),
    createdAt: archivedSessions.find((session) => session.id === currentArchiveId)?.createdAt || Date.now(),
    updatedAt: Date.now(),
    messages: currentConversation.map((message) => cloneMessageRecord(message))
  };

  currentArchiveId = archivePayload.id;

  const nextSessions = archivedSessions.filter((session) => session.id !== archivePayload.id);
  archivedSessions = [archivePayload, ...nextSessions].slice(0, MAX_ARCHIVE_COUNT);
  saveArchivedSessions();
  renderArchiveList();
}

function renderArchiveList() {
  archiveList.innerHTML = "";
  archiveEmpty.hidden = archivedSessions.length > 0;

  archivedSessions.forEach((session) => {
    const card = archiveTemplate.content.firstElementChild.cloneNode(true);
    card.dataset.archiveId = session.id;
    card.querySelector(".archive-title").textContent = session.title;
    card.querySelector(".archive-meta").textContent = `${formatArchiveTime(session.updatedAt)} · ${session.messages.length} 条消息`;

    card.querySelector(".archive-restore").addEventListener("click", () => {
      restoreArchivedSession(session.id);
    });
    card.querySelector(".archive-delete").addEventListener("click", () => {
      deleteArchivedSession(session.id);
    });

    archiveList.appendChild(card);
  });
}

function clearRenderedMessages() {
  chatTimeline.querySelectorAll(".message").forEach((node) => node.remove());
  messageStateMap.clear();
  currentRunMessageMap = new Map();
}

function resetCurrentWorkspace() {
  currentConversation = [];
  currentArchiveId = "";
  clearRenderedMessages();
  syncEmptyState();
  updateComparisonLayout();
  syncConversationActions();
}

function restoreConversation(messages) {
  currentConversation = messages.map((message) => cloneMessageRecord(message));
  clearRenderedMessages();
  currentConversation.forEach((message) => {
    createMessageBubble(message, { scroll: false });
  });
  syncEmptyState();
  updateComparisonLayout();
  syncConversationActions();
}

function restoreArchivedSession(archiveId) {
  const session = archivedSessions.find((item) => item.id === archiveId);
  if (!session) {
    return;
  }

  closeStream();
  currentArchiveId = session.id;
  restoreConversation(session.messages);
  chatTimeline.scrollTop = 0;
}

function deleteArchivedSession(archiveId) {
  archivedSessions = archivedSessions.filter((session) => session.id !== archiveId);
  if (currentArchiveId === archiveId) {
    currentArchiveId = "";
  }
  saveArchivedSessions();
  renderArchiveList();
}

function syncEmptyState() {
  emptyState.hidden = currentConversation.length > 0;
}

function getCurrentAssistantCount() {
  return currentConversation.filter((message) => message.type === "assistant").length;
}

function updateComparisonLayout() {
  const assistantCount = getCurrentAssistantCount();
  chatTimeline.classList.remove("compare-layout-1", "compare-layout-2", "compare-layout-3");

  if (assistantCount === 2) {
    chatTimeline.classList.add("compare-layout-2");
    return;
  }

  if (assistantCount >= 3) {
    chatTimeline.classList.add("compare-layout-3");
    return;
  }

  chatTimeline.classList.add("compare-layout-1");
}

function syncConversationActions() {
  const hasMessages = currentConversation.length > 0;
  const collapsibleMessages = currentConversation.filter((message) => {
    if (!message.isComplete || message.type !== "assistant") {
      return false;
    }

    return Boolean(getRecordDisplayContent(message));
  });

  const allCollapsed =
    collapsibleMessages.length > 0 && collapsibleMessages.every((message) => message.collapsed);

  archiveButton.disabled = !hasMessages;
  collapseAllButton.disabled = collapsibleMessages.length === 0;
  collapseAllButton.textContent = allCollapsed ? "展开全部" : "折叠全部";
}

function enabledPlatforms() {
  return currentPlatforms.filter((platform) => platform.enabled !== false);
}

function selectedReadyPlatforms() {
  return currentPlatforms.filter(
    (platform) =>
      platform.enabled !== false && (platform.mode === "mock" || platform.authStatus === "ready")
  );
}

function getPlatform(platformId) {
  return currentPlatforms.find((platform) => platform.id === platformId) || null;
}

function replacePlatform(nextPlatform) {
  currentPlatforms = currentPlatforms.map((platform) =>
    platform.id === nextPlatform.id ? { ...platform, ...nextPlatform } : platform
  );
  const merged = getPlatform(nextPlatform.id);
  if (merged) {
    updatePlatformCard(merged);
  }
  updateSummary();
}

function setPlatformEnabled(platformId, enabled) {
  currentPlatforms = currentPlatforms.map((platform) =>
    platform.id === platformId ? { ...platform, enabled } : platform
  );
  saveEnabledPlatformIds();
  const updated = getPlatform(platformId);
  if (updated) {
    updatePlatformCard(updated);
  }
  updateSummary();
}

function authText(platform) {
  const prefixMap = {
    ready: "已就绪",
    saved: "已保存会话",
    checking: "校验中",
    failed: "校验失败",
    login_required: "需要登录"
  };
  const label = prefixMap[platform.authStatus] || "需要登录";
  return `账号状态：${label}${platform.authMessage ? ` · ${platform.authMessage}` : ""}`;
}

function buttonText(platform) {
  if (platform.mode === "mock") {
    return "Mock 无需登录";
  }

  if (platform.authStatus === "checking") {
    return "校验中...";
  }

  if (platform.authStatus === "ready") {
    return "重新校验账号";
  }

  return "登录 / 校验账号";
}

function createPlatformCard(platform) {
  const card = platformTemplate.content.firstElementChild.cloneNode(true);
  const toggleInput = card.querySelector(".platform-enable");
  const button = card.querySelector(".account-button");

  toggleInput.addEventListener("change", () => {
    setPlatformEnabled(platform.id, toggleInput.checked);
  });

  button.addEventListener("click", () => handlePlatformAuth(platform.id));

  platformList.appendChild(card);
  platformCardMap.set(platform.id, card);
  updatePlatformCard(platform);
}

function updatePlatformCard(platform) {
  const card = platformCardMap.get(platform.id);
  if (!card) {
    return;
  }

  card.style.setProperty("--platform-accent", platform.themeColor || "#5b6cff");
  card.classList.toggle("platform-card-disabled", platform.enabled === false);
  card.querySelector(".platform-icon").src = platform.iconUrl || "";
  card.querySelector(".platform-icon").alt = platform.name;
  card.querySelector(".platform-name").textContent = platform.name;
  card.querySelector(".platform-provider").textContent = platform.providerLabel || "";
  card.querySelector(".platform-rank").textContent = `#${platform.strengthRank || "-"}`;
  card.querySelector(".platform-model").textContent = platform.modelLabel || "未标注模型";
  card.querySelector(".platform-attachment").textContent = platform.supportsAttachments
    ? "支持图片 / PDF"
    : "仅文本";
  card.querySelector(".platform-auth").textContent = authText(platform);

  const toggleInput = card.querySelector(".platform-enable");
  const toggleText = card.querySelector(".platform-toggle-text");
  toggleInput.checked = platform.enabled !== false;
  toggleText.textContent = platform.enabled !== false ? "已开启" : "已关闭";

  const button = card.querySelector(".account-button");
  button.textContent = buttonText(platform);
  button.disabled = platform.mode === "mock" || platform.authStatus === "checking";
}

function renderPlatforms(platforms) {
  platformList.innerHTML = "";
  platformCardMap.clear();
  currentPlatforms = applyPlatformSelection(platforms);
  currentPlatforms.forEach((platform) => createPlatformCard(platform));
  updateSummary();
}

function updateSummary() {
  const enabledCount = enabledPlatforms().length;
  const readyEnabledCount = selectedReadyPlatforms().length;
  const totalCount = currentPlatforms.length;

  platformSummary.textContent = `已开启 ${enabledCount} / 可发送 ${readyEnabledCount} / 全部 ${totalCount}`;
  submitButton.disabled = readyEnabledCount === 0;

  if (enabledCount === 2) {
    chatNote.textContent = "当前选择 2 个平台，完成后会自动左右分屏，方便你直接对比两份结果。";
  } else if (enabledCount >= 3) {
    chatNote.textContent = "当前选择多个平台，完成后会自动切换为自适应网格视图，并在每轮结束后自动归档。";
  } else if (enabledCount === 1) {
    chatNote.textContent = "当前只开启 1 个平台，结果会聚焦展示；新一轮发送前上一轮会自动归档。";
  } else {
    chatNote.textContent = "请先开启至少 1 个平台，再发送提示词。";
  }
}

function restoreSubmitAvailability() {
  submitButton.disabled = selectedReadyPlatforms().length === 0;
}

function renderAttachmentList() {
  attachmentList.innerHTML = "";

  if (selectedFiles.length === 0) {
    attachmentHint.textContent = "支持 PDF / PNG / JPG / WEBP / GIF，单文件最大 15MB。";
    return;
  }

  attachmentHint.textContent = `已选择 ${selectedFiles.length} 个附件，只会附加到本轮已开启且支持附件的平台。`;

  selectedFiles.forEach((file) => {
    const pill = document.createElement("div");
    pill.className = "attachment-pill";
    pill.innerHTML = `<strong>${resolveAttachmentType(file) === "application/pdf" ? "PDF" : "IMG"}</strong><span>${escapeHtml(file.name)}</span><span>${formatBytes(file.size)}</span>`;
    attachmentList.appendChild(pill);
  });
}

function clearComposer() {
  promptInput.value = "";
  attachmentsInput.value = "";
  selectedFiles = [];
  renderAttachmentList();
}

async function loadPlatforms() {
  const response = await fetch("/api/platforms");
  const data = await response.json();
  modeBadge.textContent = `mode: ${data.mode}`;
  renderPlatforms(data.platforms);
}

async function handlePlatformAuth(platformId) {
  const platform = getPlatform(platformId);
  if (!platform || platform.mode === "mock") {
    return;
  }

  replacePlatform({
    ...platform,
    authStatus: "checking",
    authMessage: "正在打开浏览器并等待你完成登录..."
  });

  try {
    const response = await fetch(`/api/platforms/${encodeURIComponent(platformId)}/auth`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ interactive: true })
    });
    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "账号校验失败");
    }

    replacePlatform(result);
  } catch (error) {
    replacePlatform({
      ...platform,
      authStatus: "failed",
      authMessage: error.message
    });
  }
}

function statusFromStage(stage, fallback = "处理中") {
  return STAGE_STATUS_MAP[stage] || fallback;
}

function describePendingMessage(record) {
  const pendingLength = String(record.pendingContent || "").trim().length;

  if (record.progressMessage && pendingLength === 0) {
    return record.progressMessage;
  }

  if (pendingLength > 0) {
    return `${record.progressMessage || "正在接收平台返回内容。"} 已接收 ${pendingLength} 字，完成后再展示全文。`;
  }

  return record.progressMessage || "正在等待平台返回内容。";
}

function updateMessageCollapseState(entry) {
  const hasFinalContent = Boolean(getRecordDisplayContent(entry.record));
  const canToggle =
    entry.record.type === "assistant" &&
    entry.record.isComplete &&
    hasFinalContent &&
    !entry.record.hasError;
  const expanded = !entry.record.collapsed;

  entry.root.classList.toggle("message-collapsed", canToggle && entry.record.collapsed);
  entry.content.hidden =
    !hasFinalContent ||
    (entry.record.type === "assistant" && !entry.record.isComplete && !entry.record.hasError) ||
    (canToggle && entry.record.collapsed);

  entry.toggle.hidden = !canToggle;
  entry.toggle.disabled = !canToggle;
  entry.toggle.textContent = entry.record.collapsed ? "展开" : "折叠";
  entry.toggle.setAttribute("aria-expanded", String(canToggle ? expanded : false));
}

function syncMessageBubble(entry) {
  entry.root.classList.toggle("message-error", Boolean(entry.record.hasError));
  entry.root.classList.toggle(
    "message-pending",
    entry.record.type === "assistant" && !entry.record.isComplete && !entry.record.hasError
  );

  entry.status.textContent = entry.record.status;
  entry.meta.textContent = entry.record.meta;

  const displayContent = getRecordDisplayContent(entry.record);
  setMessageContent(entry.content, displayContent);

  const shouldShowProgress =
    entry.record.type === "assistant" && !entry.record.isComplete && !entry.record.hasError;
  entry.progress.hidden = !shouldShowProgress;
  entry.progressText.textContent = shouldShowProgress ? describePendingMessage(entry.record) : "";

  updateMessageCollapseState(entry);
}

function createMessageBubble(record, { scroll = true } = {}) {
  const message = messageTemplate.content.firstElementChild.cloneNode(true);
  const avatarIcon = message.querySelector(".message-avatar-icon");
  const avatarLabel = message.querySelector(".message-avatar-label");
  const contentNode = message.querySelector(".message-content");
  const progressNode = message.querySelector(".message-progress");
  const progressTextNode = message.querySelector(".message-progress-text");
  const statusNode = message.querySelector(".message-status");
  const metaNode = message.querySelector(".message-meta");
  const toggleButton = message.querySelector(".message-toggle");

  message.dataset.messageId = record.id;
  message.dataset.messageType = record.type;
  message.classList.add(record.type === "user" ? "message-user" : "message-assistant");
  message.style.setProperty("--message-accent", record.accent);

  if (record.type === "user") {
    avatarLabel.textContent = "你";
    avatarIcon.remove();
  } else {
    avatarLabel.remove();
    avatarIcon.src = record.iconUrl;
    avatarIcon.alt = record.author;
  }

  message.querySelector(".message-author").textContent = record.author;

  const entry = {
    record,
    root: message,
    status: statusNode,
    meta: metaNode,
    content: contentNode,
    progress: progressNode,
    progressText: progressTextNode,
    toggle: toggleButton
  };

  toggleButton.addEventListener("click", () => {
    entry.record.collapsed = !entry.record.collapsed;
    updateMessageCollapseState(entry);
    syncConversationActions();
  });

  syncMessageBubble(entry);
  messageStateMap.set(record.id, entry);

  chatTimeline.appendChild(message);
  if (scroll) {
    message.scrollIntoView({ block: "end", behavior: "smooth" });
  }

  return entry;
}

function renderUserMessage(prompt, attachments, activePlatforms) {
  const metaParts = [
    `本轮平台：${activePlatforms.map((platform) => platform.name).join("、")}`
  ];

  if (attachments.length > 0) {
    metaParts.push(`附件 ${attachments.length} 个`);
  } else {
    metaParts.push("纯文本提问");
  }

  const record = createMessageRecord({
    id: `user-${Date.now()}`,
    type: "user",
    author: "你",
    status: "已发送",
    meta: metaParts.join(" · "),
    content: prompt,
    finalContent: prompt,
    isComplete: true
  });

  currentConversation.push(record);
  syncEmptyState();
  updateComparisonLayout();
  syncConversationActions();
  createMessageBubble(record);
}

function prepareAssistantBubbles(platforms) {
  currentRunMessageMap = new Map();

  platforms.forEach((platform) => {
    const record = createMessageRecord({
      id: `assistant-${platform.id}-${Date.now()}`,
      type: "assistant",
      author: platform.name,
      iconUrl: platform.iconUrl,
      accent: platform.themeColor,
      status: "等待中",
      meta: `${platform.modelLabel} · ${platform.supportsAttachments ? "支持附件" : "仅文本"} · 已开启`,
      pendingContent: "",
      finalContent: "",
      progressMessage: "等待平台开始处理。",
      isComplete: false,
      stage: "launching"
    });

    currentConversation.push(record);
    createMessageBubble(record);
    currentRunMessageMap.set(platform.id, record.id);
  });

  syncEmptyState();
  updateComparisonLayout();
  syncConversationActions();
}

function updateAssistantBubble(
  platformId,
  { status, meta, pendingContent, deltaText, finalContent, progressMessage, stage, error, isComplete } = {}
) {
  const messageId = currentRunMessageMap.get(platformId);
  const entry = messageId ? messageStateMap.get(messageId) : null;
  if (!entry) {
    return;
  }

  if (status) {
    entry.record.status = status;
  }

  if (meta) {
    entry.record.meta = meta;
  }

  if (stage) {
    entry.record.stage = stage;
  }

  if (typeof progressMessage === "string") {
    entry.record.progressMessage = progressMessage;
  }

  if (typeof pendingContent === "string") {
    entry.record.pendingContent = pendingContent;
  } else if (typeof deltaText === "string" && deltaText) {
    entry.record.pendingContent = `${entry.record.pendingContent || ""}${deltaText}`;
  }

  if (typeof finalContent === "string") {
    entry.record.finalContent = finalContent;
    entry.record.content = finalContent;
  }

  if (error) {
    entry.record.hasError = true;
    entry.record.isComplete = true;
    entry.record.stage = "error";
    entry.record.status = "失败";
    entry.record.progressMessage = "";
    entry.record.pendingContent = "";
    entry.record.finalContent = error;
    entry.record.content = error;
    entry.record.collapsed = false;
  }

  if (isComplete === true) {
    entry.record.isComplete = true;
    entry.record.progressMessage = "";

    if (!entry.record.finalContent && entry.record.pendingContent) {
      entry.record.finalContent = entry.record.pendingContent;
      entry.record.content = entry.record.pendingContent;
    }

    entry.record.pendingContent = "";
  }

  syncMessageBubble(entry);
  syncConversationActions();
}

function closeStream() {
  if (currentAbortController) {
    currentAbortController.abort();
    currentAbortController = null;
  }
}

function parseEventChunk(chunk) {
  const lines = chunk.split("\n");
  let eventName = "message";
  const dataLines = [];

  for (const line of lines) {
    if (line.startsWith("event:")) {
      eventName = line.slice(6).trim();
    }

    if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trim());
    }
  }

  if (dataLines.length === 0) {
    return null;
  }

  return {
    eventName,
    data: JSON.parse(dataLines.join("\n"))
  };
}

function handleStreamEvent(eventName, data) {
  if (eventName === "session") {
    data.platforms.forEach((platform) => {
      updateAssistantBubble(platform.id, {
        stage: "queueing",
        status: statusFromStage("queueing"),
        progressMessage: "已进入任务队列，等待平台处理。"
      });
    });
    return;
  }

  if (eventName === "start") {
    updateAssistantBubble(data.platformId, {
      stage: data.stage || "preparing",
      status: statusFromStage(data.stage, "处理中"),
      progressMessage: data.message || "正在处理请求。"
    });
    return;
  }

  if (eventName === "delta") {
    updateAssistantBubble(data.platformId, {
      status: statusFromStage("answering", "生成中"),
      pendingContent: typeof data.text === "string" ? data.text : undefined,
      deltaText: data.delta
    });
    return;
  }

  if (eventName === "complete") {
    if (data.type === "session-complete") {
      currentAbortController = null;
      upsertCurrentArchive();
      updateSummary();
      return;
    }

    updateAssistantBubble(data.platformId, {
      stage: "complete",
      status: statusFromStage("complete"),
      finalContent: typeof data.text === "string" ? data.text : undefined,
      isComplete: true
    });
    return;
  }

  if (eventName === "error") {
    if (!data.platformId) {
      platformSummary.textContent = `请求失败：${data.error}`;
      currentAbortController = null;
      restoreSubmitAvailability();
      return;
    }

    updateAssistantBubble(data.platformId, { error: data.error });
    upsertCurrentArchive();
  }
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error(`读取文件失败：${file.name}`));
    reader.readAsDataURL(file);
  });
}

async function buildPayload(prompt, files = selectedFiles) {
  const attachments = await Promise.all(
    files.map(async (file) => ({
      name: file.name,
      type: resolveAttachmentType(file),
      data: await readFileAsDataUrl(file)
    }))
  );

  return {
    prompt,
    attachments,
    platformIds: selectedReadyPlatforms().map((platform) => platform.id)
  };
}

async function bindStream(prompt) {
  closeStream();
  currentAbortController = new AbortController();
  submitButton.disabled = true;

  const currentFiles = [...selectedFiles];
  const payload = await buildPayload(prompt, currentFiles);
  if (payload.platformIds.length === 0) {
    currentAbortController = null;
    updateSummary();
    throw new Error("当前没有已开启且可发送的平台，请先开启平台并完成账号校验。");
  }

  if (currentConversation.length > 0) {
    upsertCurrentArchive();
    resetCurrentWorkspace();
  }

  const activePlatforms = payload.platformIds
    .map((platformId) => getPlatform(platformId))
    .filter(Boolean);

  renderUserMessage(prompt, currentFiles, activePlatforms);
  clearComposer();
  prepareAssistantBubbles(activePlatforms);

  const response = await fetch("/api/stream", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload),
    signal: currentAbortController.signal
  });

  if (!response.ok || !response.body) {
    const errorPayload = await response.json().catch(() => ({ error: "请求失败" }));
    currentAbortController = null;
    updateSummary();
    throw new Error(errorPayload.error || "请求失败");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() || "";

    chunks
      .map((chunk) => chunk.trim())
      .filter(Boolean)
      .forEach((chunk) => {
        const parsed = parseEventChunk(chunk);
        if (parsed) {
          handleStreamEvent(parsed.eventName, parsed.data);
        }
      });
  }

  const tail = buffer.trim();
  if (tail) {
    const parsed = parseEventChunk(tail);
    if (parsed) {
      handleStreamEvent(parsed.eventName, parsed.data);
    }
  }

  currentAbortController = null;
  upsertCurrentArchive();
  updateSummary();
}

async function submitCurrentPrompt() {
  const prompt = promptInput.value.trim();
  if (!prompt) {
    promptInput.focus();
    return;
  }

  try {
    await bindStream(prompt);
  } catch (error) {
    platformSummary.textContent = `请求失败：${error.message}`;
    restoreSubmitAvailability();
  }
}

attachmentsInput.addEventListener("change", () => {
  const nextFiles = Array.from(attachmentsInput.files || []);
  const validFiles = [];
  const rejectedFiles = [];

  nextFiles.forEach((file) => {
    const resolvedType = resolveAttachmentType(file);

    if (!ALLOWED_ATTACHMENT_TYPES.has(resolvedType)) {
      rejectedFiles.push(`${file.name}：格式不支持`);
      return;
    }

    if (file.size > MAX_ATTACHMENT_BYTES) {
      rejectedFiles.push(`${file.name}：超过 15MB`);
      return;
    }

    validFiles.push(file);
  });

  selectedFiles = validFiles;
  renderAttachmentList();

  if (rejectedFiles.length > 0) {
    attachmentHint.textContent = `以下文件已忽略：${rejectedFiles.join("；")}`;
  }
});

submitButton.addEventListener("click", () => {
  submitCurrentPrompt();
});

archiveButton.addEventListener("click", () => {
  upsertCurrentArchive();
});

collapseAllButton.addEventListener("click", () => {
  const collapsibleMessages = currentConversation.filter(
    (message) => message.type === "assistant" && message.isComplete && getRecordDisplayContent(message)
  );

  if (collapsibleMessages.length === 0) {
    return;
  }

  const nextCollapsed = !collapsibleMessages.every((message) => message.collapsed);
  collapsibleMessages.forEach((message) => {
    message.collapsed = nextCollapsed;
  });

  messageStateMap.forEach((entry) => {
    updateMessageCollapseState(entry);
  });
  syncConversationActions();
});

promptInput.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing) {
    return;
  }

  event.preventDefault();
  submitCurrentPrompt();
});

archivedSessions = loadArchivedSessions();
renderArchiveList();
renderAttachmentList();
syncEmptyState();
updateComparisonLayout();
syncConversationActions();

loadPlatforms().catch((error) => {
  platformSummary.textContent = `平台加载失败：${error.message}`;
});
