/**
 * Lightweight Electron Client ("حسابداری مِه - نسخه کلاینت")
 * ----------------------------------------------------------------------
 * - Zero PostgreSQL / Zero embedded server bundled (ultra-lightweight client).
 * - Connects directly to any central Linux or Electron Server (HTTP or HTTPS).
 * - Supports Iran offline/private-CA HTTPS certificates ONLY for the explicitly
 *   user-approved server hostname.
 */

const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, dialog } = require('electron');
const http = require('http');
const https = require('https');
const path = require('path');
const fs = require('fs');

let mainWindow = null;
let tray = null;
let isQuitting = false;

function getClientConfigPath() {
  return path.join(app.getPath('userData'), 'client-config.json');
}

function loadClientConfig() {
  const defaults = {
    serverUrl: '',
    recentUrls: [],
    trustOfflineCert: false,
  };
  try {
    const p = getClientConfigPath();
    if (fs.existsSync(p)) {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
      return {
        serverUrl: String(parsed.serverUrl || '').trim().replace(/\/+$/, ''),
        recentUrls: Array.isArray(parsed.recentUrls)
          ? parsed.recentUrls.filter((u) => typeof u === 'string').slice(0, 8)
          : [],
        trustOfflineCert: Boolean(parsed.trustOfflineCert),
      };
    }
  } catch {
    // ignore malformed file
  }
  return defaults;
}

function saveClientConfig(cfg) {
  try {
    const p = getClientConfigPath();
    const dir = path.dirname(p);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(p, JSON.stringify(cfg, null, 2), 'utf-8');
  } catch (err) {
    console.error('[Client Config] Save error:', err.message);
  }
}

function normalizeServerUrl(raw) {
  let clean = String(raw || '').trim().replace(/\/+$/, '');
  if (!clean) return '';
  if (!/^https?:\/\//i.test(clean)) {
    clean = `http://${clean}`;
  }
  const u = new URL(clean);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error('پروتکل آدرس سرور باید http یا https باشد.');
  }
  return `${u.protocol}//${u.host}`;
}

function probeCentralServer(serverUrl, trustOfflineCert) {
  return new Promise((resolve) => {
    let parsed;
    try {
      parsed = new URL(`${serverUrl}/api/health`);
    } catch {
      resolve({ ok: false, error: 'فرمت آدرس سرور معتبر نیست.' });
      return;
    }

    const transport = parsed.protocol === 'https:' ? https : http;
    const req = transport.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: parsed.pathname,
        method: 'GET',
        timeout: 6000,
        rejectUnauthorized: !trustOfflineCert,
      },
      (res) => {
        let body = '';
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          if (res.statusCode && res.statusCode >= 200 && res.statusCode < 400) {
            resolve({ ok: true, status: res.statusCode, body: body.slice(0, 500) });
          } else {
            resolve({ ok: false, error: `سرور پاسخ خطا برگرداند (کد ${res.statusCode}).` });
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, error: 'زمان اتصال به سرور به پایان رسید (Timeout).' });
    });

    req.on('error', (err) => {
      resolve({ ok: false, error: `عدم برقراری ارتباط با سرور: ${err.message}` });
    });

    req.end();
  });
}

function getAppIconPath() {
  const candidates = [
    path.join(__dirname, 'public', 'icon.png'),
    path.join(__dirname, 'assets', 'icon.png'),
    path.join(__dirname, 'src-tauri', 'icons', 'icon.png'),
    path.join(__dirname, 'src-tauri', 'icons', '128x128.png'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || undefined;
}

async function openConnectScreen() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  await mainWindow.loadFile(path.join(__dirname, 'electron-client-connect.html'));
}

async function connectToSavedServer() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const cfg = loadClientConfig();
  if (!cfg.serverUrl) {
    await openConnectScreen();
    return;
  }
  try {
    await mainWindow.loadURL(cfg.serverUrl);
  } catch (err) {
    console.error('[Client] Failed to load server URL:', cfg.serverUrl, err.message);
    await openConnectScreen();
  }
}

function buildClientMenuAndTray() {
  const cfg = loadClientConfig();

  const template = [
    {
      label: 'کلاینت حسابداری مِه',
      submenu: [
        {
          label: cfg.serverUrl ? `سرور متصل: ${cfg.serverUrl}` : 'سرور مرکزی تنظیم نشده است',
          enabled: false,
        },
        {
          label: 'تغییر آدرس سرور مرکزی...',
          click: () => void openConnectScreen(),
        },
        {
          label: 'اتصال مجدد به سرور',
          click: () => void connectToSavedServer(),
        },
        { type: 'separator' },
        {
          label: 'خروج',
          click: () => {
            isQuitting = true;
            app.quit();
          },
        },
      ],
    },
    {
      label: 'نمایش',
      submenu: [
        { role: 'reload', label: 'بارگذاری مجدد' },
        { role: 'resetZoom', label: 'بزرگنمایی پیش‌فرض' },
        { role: 'zoomIn', label: 'بزرگنمایی' },
        { role: 'zoomOut', label: 'کوچک‌نمایی' },
        { type: 'separator' },
        { role: 'toggleDevTools', label: 'ابزار توسعه‌دهنده' },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));

  if (!tray) {
    try {
      const iconPath = getAppIconPath();
      const iconImg = iconPath ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
      tray = new Tray(iconImg);
      tray.setToolTip('کلاینت حسابداری مِه');
      tray.on('double-click', () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      });
    } catch {
      tray = null;
    }
  }

  if (tray) {
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: cfg.serverUrl || 'کلاینت حسابداری مِه', enabled: false },
        { label: 'نمایش پنجره', click: () => { mainWindow?.show(); mainWindow?.focus(); } },
        { label: 'تغییر آدرس سرور مرکزی...', click: () => void openConnectScreen() },
        { type: 'separator' },
        { label: 'خروج', click: () => { isQuitting = true; app.quit(); } },
      ])
    );
  }
}

function registerClientIpc() {
  ipcMain.handle('client:get-config', async () => loadClientConfig());

  ipcMain.handle('client:test-connection', async (_event, { serverUrl, trustOfflineCert }) => {
    try {
      const normalized = normalizeServerUrl(serverUrl);
      if (!normalized) return { ok: false, error: 'آدرس سرور مرکزی را وارد کنید.' };
      const result = await probeCentralServer(normalized, Boolean(trustOfflineCert));
      return { ...result, normalizedUrl: normalized };
    } catch (err) {
      return { ok: false, error: err.message || 'آدرس سرور معتبر نیست.' };
    }
  });

  ipcMain.handle('client:save-and-connect', async (_event, { serverUrl, trustOfflineCert }) => {
    const normalized = normalizeServerUrl(serverUrl);
    if (!normalized) throw new Error('آدرس سرور مرکزی وارد نشده است.');
    const prev = loadClientConfig();
    const nextRecent = [normalized, ...prev.recentUrls.filter((u) => u !== normalized)].slice(0, 8);
    const nextCfg = {
      serverUrl: normalized,
      recentUrls: nextRecent,
      trustOfflineCert: Boolean(trustOfflineCert),
    };
    saveClientConfig(nextCfg);
    buildClientMenuAndTray();
    await connectToSavedServer();
    return nextCfg;
  });

  ipcMain.handle('client:open-connect-screen', async () => {
    await openConnectScreen();
    return true;
  });

  // Compatibility with SettingsView when loaded from central server
  ipcMain.handle('electron:get-server-status', async () => {
    const cfg = loadClientConfig();
    return {
      isElectron: true,
      isClientOnly: true,
      mode: 'client',
      port: 0,
      remoteUrl: cfg.serverUrl,
      dataDir: '',
      pgDataDir: '',
      dbEngine: 'remote-central-server',
      lanUrls: [],
      localUrl: cfg.serverUrl,
      serverRunning: false,
    };
  });

  ipcMain.handle('electron:connect-remote', async (_event, remoteUrl) => {
    const normalized = normalizeServerUrl(remoteUrl);
    const prev = loadClientConfig();
    const nextCfg = {
      ...prev,
      serverUrl: normalized,
      recentUrls: [normalized, ...prev.recentUrls.filter((u) => u !== normalized)].slice(0, 8),
    };
    saveClientConfig(nextCfg);
    buildClientMenuAndTray();
    await connectToSavedServer();
    return {
      isElectron: true,
      isClientOnly: true,
      mode: 'client',
      port: 0,
      remoteUrl: normalized,
      dataDir: '',
      pgDataDir: '',
      dbEngine: 'remote-central-server',
      lanUrls: [],
      localUrl: normalized,
      serverRunning: false,
    };
  });
}

// Allow user-approved offline/Iran-CA certificate ONLY for the explicitly configured server host
app.on('certificate-error', (event, _webContents, url, _error, _certificate, callback) => {
  const cfg = loadClientConfig();
  if (cfg.trustOfflineCert && cfg.serverUrl) {
    try {
      const targetHost = new URL(url).host;
      const trustedHost = new URL(cfg.serverUrl).host;
      if (targetHost === trustedHost) {
        event.preventDefault();
        callback(true);
        return;
      }
    } catch {
      // fall through
    }
  }
  callback(false);
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    registerClientIpc();

    mainWindow = new BrowserWindow({
      width: 1366,
      height: 840,
      minWidth: 960,
      minHeight: 640,
      title: 'حسابداری مِه - نسخه کلاینت شبکه',
      icon: getAppIconPath(),
      webPreferences: {
        preload: path.join(__dirname, 'electron-client-preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    mainWindow.webContents.on('did-fail-load', (_e, errorCode) => {
      if (errorCode === -3) return; // aborted navigation
      void openConnectScreen();
    });

    buildClientMenuAndTray();
    await connectToSavedServer();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' || isQuitting) {
      app.quit();
    }
  });
}
