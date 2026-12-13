const fs = require("node:fs");
const path = require("node:path");
const {
  app,
  BrowserWindow,
  Menu,
  ipcMain,
  shell,
} = require("electron");

const APP_URL = (
  process.env.NOTEPULSE_DESKTOP_URL || "https://note-pulse1.vercel.app"
).replace(/\/$/, "");

const ALLOWED_INTERNAL_HOSTS = new Set([
  new URL(APP_URL).hostname,
  "note-pulse1.vercel.app",
  "note-pulse1-git-main-douglas-a6e8.vercel.app",
  "vgfvmbwhijebjqrxguiy.supabase.co",
  "localhost",
  "127.0.0.1",
]);

let mainWindow = null;

function getStatePath() {
  return path.join(app.getPath("userData"), "window-state.json");
}

function loadWindowState() {
  try {
    const raw = fs.readFileSync(getStatePath(), "utf8");
    const parsed = JSON.parse(raw);
    return {
      width: Number(parsed.width) || 1280,
      height: Number(parsed.height) || 840,
      maximized: Boolean(parsed.maximized),
    };
  } catch {
    return { width: 1280, height: 840, maximized: false };
  }
}

function saveWindowState(win) {
  try {
    const maximized = win.isMaximized();
    const bounds = maximized ? win.getNormalBounds() : win.getBounds();
    fs.writeFileSync(
      getStatePath(),
      JSON.stringify({
        width: bounds.width,
        height: bounds.height,
        maximized,
      }),
      "utf8"
    );
  } catch {
    // Ignore persistence errors on shutdown
  }
}

function isInternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return false;
    }
    return ALLOWED_INTERNAL_HOSTS.has(parsed.hostname);
  } catch {
    return false;
  }
}

function navigateTo(routePath) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const target = routePath.startsWith("http")
    ? routePath
    : `${APP_URL}${routePath}`;
  void mainWindow.loadURL(target);
}

function buildAppMenu() {
  const template = [
    {
      label: "File",
      submenu: [
        {
          label: "Reload",
          accelerator: "CmdOrCtrl+R",
          click: () => mainWindow?.webContents.reload(),
        },
        {
          label: "Open in Default Browser",
          click: () => {
            const currentUrl = mainWindow?.webContents.getURL();
            if (currentUrl && currentUrl.startsWith("http")) {
              void shell.openExternal(currentUrl);
            } else {
              void shell.openExternal(APP_URL);
            }
          },
        },
        { type: "separator" },
        { role: "quit", label: "Exit NotePulse" },
      ],
    },
    {
      label: "Navigate",
      submenu: [
        {
          label: "Back",
          accelerator: "Alt+Left",
          click: () => {
            if (mainWindow?.webContents.navigationHistory.canGoBack()) {
              mainWindow.webContents.navigationHistory.goBack();
            }
          },
        },
        {
          label: "Forward",
          accelerator: "Alt+Right",
          click: () => {
            if (mainWindow?.webContents.navigationHistory.canGoForward()) {
              mainWindow.webContents.navigationHistory.goForward();
            }
          },
        },
        { type: "separator" },
        { label: "Today's Revision", click: () => navigateTo("/dashboard") },
        { label: "Courses", click: () => navigateTo("/courses") },
        { label: "Flashcards", click: () => navigateTo("/flashcards") },
        { label: "Quizzes", click: () => navigateTo("/quizzes") },
        { label: "Summarize", click: () => navigateTo("/summarize") },
        { label: "Schedule", click: () => navigateTo("/schedule") },
        { label: "Passkeys & Biometrics", click: () => navigateTo("/security") },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createMainWindow() {
  const state = loadWindowState();

  const win = new BrowserWindow({
    title: "NotePulse",
    width: state.width,
    height: state.height,
    minWidth: 920,
    minHeight: 620,
    backgroundColor: "#060713",
    icon: path.join(__dirname, "assets", "icon.ico"),
    show: false,
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });

  // Tag User-Agent so the web app knows the desktop shell already played the opening film
  const baseUA = win.webContents.getUserAgent();
  win.webContents.setUserAgent(`${baseUA} NotePulseDesktop/1.0`);

  if (state.maximized) {
    win.maximize();
  }

  win.once("ready-to-show", () => {
    win.show();
  });

  win.on("close", () => {
    saveWindowState(win);
  });

  win.on("closed", () => {
    mainWindow = null;
  });

  // Open external links in the system's default browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isInternalUrl(url)) {
      void win.loadURL(url);
      return { action: "deny" };
    }
    if (url.startsWith("https://") || url.startsWith("http://")) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  // Show branded offline fallback screen if network is unavailable
  win.webContents.on(
    "did-fail-load",
    (_event, errorCode, _errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame) return;
      // Ignore benign aborted navigations (-3)
      if (errorCode === -3) return;
      if (validatedURL && validatedURL.startsWith("file://")) return;
      void win.loadFile(path.join(__dirname, "offline.html"));
    }
  );

  mainWindow = win;
  // Launch immediately into the local 3.6s NotePulse opening film, then open live app
  void win.loadFile(path.join(__dirname, "intro.html"));
}

// Enforce single desktop instance
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  ipcMain.handle("notepulse:finish-intro", async () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      await mainWindow.loadURL(APP_URL);
    }
  });

  ipcMain.handle("notepulse:retry-connection", async () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      await mainWindow.loadURL(APP_URL);
    }
  });

  app.whenReady().then(() => {
    buildAppMenu();
    createMainWindow();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });
}
