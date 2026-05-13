import path from "node:path";
import { app, BrowserWindow, shell, dialog } from "electron";

process.env.PLATFORM_MODE = process.env.PLATFORM_MODE || "browser";
process.env.BROWSER_PLATFORMS = process.env.BROWSER_PLATFORMS || "all";
process.env.PLAYWRIGHT_HEADLESS = process.env.PLAYWRIGHT_HEADLESS || "false";

const SERVER_PORT = Number(process.env.PORT || "3107");

let mainWindow = null;
let server = null;

function getAppUrl() {
  return `http://127.0.0.1:${SERVER_PORT}`;
}

async function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 980,
    minWidth: 1200,
    minHeight: 760,
    autoHideMenuBar: true,
    show: false,
    title: "Communit",
    backgroundColor: "#0f172a",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.once("ready-to-show", () => {
    mainWindow?.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(getAppUrl())) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  await mainWindow.loadURL(getAppUrl());
}

async function bootstrap() {
  try {
    process.env.SESSION_ROOT_DIR =
      process.env.SESSION_ROOT_DIR || path.join(app.getPath("userData"), "sessions");

    const { startAppServer } = await import("../src/appServer.js");
    server = await startAppServer({ port: SERVER_PORT });
    await createMainWindow();
  } catch (error) {
    const message = error instanceof Error ? error.message : "未知错误";
    dialog.showErrorBox("Communit 启动失败", message);
    app.quit();
  }
}

app.whenReady().then(bootstrap);

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createMainWindow().catch(() => {});
  }
});

app.on("before-quit", async () => {
  if (!server) {
    return;
  }

  await new Promise((resolve) => server.close(resolve));
  server = null;
});
