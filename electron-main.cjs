/**
 * Self-Contained Electron Server Shell ("حسابداری مَه")
 * ----------------------------------------------------------------------
 * - Bundles ALL prerequisites + Express + embedded PostgreSQL (@electric-sql/pglite)
 *   inside the installer package (zero external Node.js or PostgreSQL required).
 * - Automatically binds 0.0.0.0:PORT and shares across the LAN/Wi-Fi network.
 * - Configurable port via UI Settings, Tray/Menu dialog, CLI (--port=XXXX), or config file.
 * - Automatically attempts to open Windows Firewall TCP rule for the active port.
 */

const { app, BrowserWindow, Tray, Menu, ipcMain, shell, dialog, nativeImage, clipboard } = require('electron');
const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const { startAccountingServer } = require('./server.cjs');

let mainWindow = null;
let portPromptWindow = null;
let tray = null;
let serverHandle = null;
let isQuitting = false;

function getCliPortOverride() {
  for (const arg of process.argv || []) {
    const match = String(arg).match(/^--port=(\d{1,5})$/);
    if (match) {
      const p = parseInt(match[1], 10);
      if (p >= 1 && p <= 65535) return p;
    }
  }
  return null;
}

function getPersistentBaseDir() {
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    return path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'accounting-data');
  }
  return path.join(app.getPath('userData'), 'accounting-data');
}

function getConfigFilePath() {
  return path.join(app.getPath('userData'), 'electron-config.json');
}

function loadElectronConfig() {
  const cliPort = getCliPortOverride();
  const defaults = {
    mode: 'server', // 'server' | 'client'
    port: cliPort || Number(process.env.PORT || 3000),
    remoteUrl: '',
    autoStartWithOs: false,
  };
  try {
    const cfgPath = getConfigFilePath();
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
      const savedPort = parseInt(String(parsed.port || 3000), 10);
      return {
        mode: parsed.mode === 'client' ? 'client' : 'server',
        port: cliPort || (savedPort >= 1 && savedPort <= 65535 ? savedPort : 3000),
        remoteUrl: String(parsed.remoteUrl || '').trim(),
        autoStartWithOs: Boolean(parsed.autoStartWithOs),
      };
    }
  } catch {
    // ignore malformed config
  }
  return defaults;
}

function saveElectronConfig(cfg) {
  try {
    const cfgPath = getConfigFilePath();
    const dir = path.dirname(cfgPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), 'utf-8');
  } catch (err) {
    console.error('[Electron Config] Save error:', err.message);
  }
}

function getLanUrls(port) {
  const urls = [];
  try {
    const ifaces = os.networkInterfaces();
    for (const name of Object.keys(ifaces)) {
      for (const info of ifaces[name] || []) {
        if ((info.family === 'IPv4' || info.family === 4) && !info.internal) {
          urls.push(`http://${info.address}:${port}`);
        }
      }
    }
  } catch {
    // ignore
  }
  return Array.from(new Set(urls));
}

function ensureWindowsFirewallPortOpen(port) {
  if (process.platform !== 'win32') return;
  const safePort = parseInt(String(port), 10);
  if (!Number.isInteger(safePort) || safePort < 1 || safePort > 65535) return;

  const ruleName = `Hesabdari-Meh-Server-TCP-${safePort}`;
  // Safe argument array via execFile (no shell interpolation)
  execFile(
    'netsh',
    ['advfirewall', 'firewall', 'show', 'rule', `name=${ruleName}`],
    { windowsHide: true },
    (checkErr) => {
      if (!checkErr) return; // rule already exists
      execFile(
        'netsh',
        [
          'advfirewall',
          'firewall',
          'add',
          'rule',
          `name=${ruleName}`,
          'dir=in',
          'action=allow',
          'protocol=TCP',
          `localport=${safePort}`,
          'profile=private,domain,public',
        ],
        { windowsHide: true },
        () => {
          // Silently ignore if not running elevated; NSIS installer already adds program & default port rule
        }
      );
    }
  );
}

function getAppIconPath() {
  const candidates = [
    path.join(__dirname, 'public', 'icon.png'),
    path.join(__dirname, 'public', 'icon.svg'),
    path.join(__dirname, 'assets', 'icon.png'),
    path.join(__dirname, 'src-tauri', 'icons', 'icon.png'),
    path.join(__dirname, 'src-tauri', 'icons', '128x128.png'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || undefined;
}

async function ensureServerStopped() {
  if (serverHandle) {
    try {
      await serverHandle.stop();
    } catch (err) {
      console.error('[Electron Server] Stop warning:', err.message);
    }
    serverHandle = null;
  }
}

async function startLocalPostgresServer(cfg) {
  await ensureServerStopped();

  const dataDir = getPersistentBaseDir();
  const pgDataDir = path.join(dataDir, 'pgdata');
  const distPath = path.join(__dirname, 'dist');

  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

  serverHandle = await startAccountingServer({
    port: cfg.port,
    host: '0.0.0.0',
    appRoot: __dirname,
    dataDir,
    pgDataDir,
    distPath,
  });

  ensureWindowsFirewallPortOpen(cfg.port);
  return serverHandle;
}

function getCurrentStatusPayload() {
  const cfg = loadElectronConfig();
  const dataDir = getPersistentBaseDir();
  return {
    isElectron: true,
    isClientOnly: false,
    mode: cfg.mode,
    port: cfg.port,
    remoteUrl: cfg.remoteUrl,
    autoStartWithOs: cfg.autoStartWithOs,
    dataDir,
    pgDataDir: path.join(dataDir, 'pgdata'),
    dbEngine:
      serverHandle?.pgEngine?.mode || (cfg.mode === 'client' ? 'remote-server' : 'postgresql-embedded'),
    lanUrls: cfg.mode === 'server' ? getLanUrls(cfg.port) : [],
    localUrl: `http://127.0.0.1:${cfg.port}`,
    serverRunning: Boolean(serverHandle),
  };
}

function buildTargetUrl(cfg) {
  if (cfg.mode === 'client' && cfg.remoteUrl) {
    return cfg.remoteUrl.replace(/\/+$/, '');
  }
  return `http://127.0.0.1:${cfg.port}`;
}

async function loadTargetInWindow(cfg) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const targetUrl = buildTargetUrl(cfg);
  try {
    await mainWindow.loadURL(targetUrl);
  } catch (err) {
    console.error('[Electron Window] Failed to load URL:', targetUrl, err.message);
    const escapedUrl = targetUrl.replace(/[<>&"']/g, '');
    const html = `
      <html dir="rtl" lang="fa">
        <head><meta charset="utf-8"><title>خطای اتصال - حسابداری مَه</title></head>
        <body style="font-family: Tahoma, sans-serif; background:#F7F7F5; color:#171717; display:flex; align-items:center; justify-content:center; height:100vh; margin:0;">
          <div style="max-width:460px; background:#FFFFFF; border:1px solid #E5E5DF; border-radius:16px; padding:28px; text-align:center;">
            <h2 style="margin-top:0; color:#B91C1C; font-size:18px;">عدم برقراری ارتباط با سرور</h2>
            <p style="font-size:13px; color:#5C5C57; line-height:1.8;">امکان اتصال به آدرس <b dir="ltr">${escapedUrl}</b> وجود نداشت.</p>
            <button onclick="window.electronAPI?.switchMode('server','').then(()=>location.reload())" style="margin-top:14px; padding:10px 20px; border:none; border-radius:10px; background:#0F5C52; color:#fff; font-weight:bold; cursor:pointer;">بازگشت به سرور محلی PostgreSQL</button>
          </div>
        </body>
      </html>
    `;
    await mainWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  }
}

function openPortConfigDialog() {
  if (portPromptWindow && !portPromptWindow.isDestroyed()) {
    portPromptWindow.focus();
    return;
  }
  const cfg = loadElectronConfig();
  const lanList = getLanUrls(cfg.port);
  portPromptWindow = new BrowserWindow({
    width: 420,
    height: 310,
    resizable: false,
    minimizable: false,
    maximizable: false,
    parent: mainWindow || undefined,
    modal: Boolean(mainWindow),
    title: 'تنظیم پورت و اشتراک شبکه - سرور حسابداری مَه',
    icon: getAppIconPath(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'electron-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const safeLan = (lanList[0] || `http://127.0.0.1:${cfg.port}`).replace(/[<>&"']/g, '');
  const html = `<!doctype html>
  <html dir="rtl" lang="fa">
  <head><meta charset="utf-8"><style>
    body{font-family:Tahoma,sans-serif;background:#F7F7F5;color:#171717;margin:0;padding:20px;font-size:13px;}
    .card{background:#fff;border:1px solid #E5E5DF;border-radius:14px;padding:18px;}
    h3{margin:0 0 8px 0;font-size:15px;}
    p{margin:0 0 12px 0;color:#5C5C57;font-size:12px;line-height:1.6;}
    input{width:100%;box-sizing:border-box;padding:10px;border:1px solid #D4D4CC;border-radius:10px;font-family:monospace;font-size:14px;text-align:center;}
    .row{display:flex;gap:8px;margin-top:14px;}
    button{flex:1;padding:10px;border-radius:10px;border:1px solid #D4D4CC;background:#fff;cursor:pointer;font-weight:bold;font-family:Tahoma;}
    .primary{background:#0F5C52;color:#fff;border-color:#0F5C52;}
    .info{background:#ECF5F3;border:1px solid #C6E2DC;color:#0F5C52;padding:8px 10px;border-radius:10px;font-size:11px;margin-bottom:12px;direction:ltr;text-align:center;font-family:monospace;}
    #err{color:#B91C1C;font-size:11px;margin-top:8px;min-height:16px;}
  </style></head>
  <body>
    <div class="card">
      <h3>تنظیم پورت سرور شبکه (LAN)</h3>
      <p>سرور روی همه کارت‌های شبکه (0.0.0.0) گوش می‌دهد و کلاینت‌ها و موبایل‌ها می‌توانند از آدرس زیر متصل شوند:</p>
      <div class="info">${safeLan}</div>
      <label style="display:block;font-weight:bold;margin-bottom:6px;">شماره پورت (۱ تا ۶۵۵۳۵):</label>
      <input id="p" type="number" min="1" max="65535" value="${cfg.port}" />
      <div id="err"></div>
      <div class="row">
        <button class="primary" id="saveBtn">ذخیره و راه‌اندازی مجدد سرور</button>
        <button onclick="window.close()">انصراف</button>
      </div>
    </div>
    <script>
      document.getElementById('saveBtn').addEventListener('click', async () => {
        const val = parseInt(document.getElementById('p').value, 10);
        const errEl = document.getElementById('err');
        if (!val || val < 1 || val > 65535) { errEl.textContent = 'پورت معتبر نیست.'; return; }
        errEl.textContent = 'در حال تغییر پورت و بازگشایی شبکه...';
        try {
          await window.electronAPI.setServerPort(val);
          window.close();
        } catch (e) {
          errEl.textContent = e && e.message ? e.message : 'خطا در تغییر پورت';
        }
      });
    </script>
  </body></html>`;

  portPromptWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  portPromptWindow.on('closed', () => {
    portPromptWindow = null;
  });
}

function buildAppMenuAndTray() {
  const cfg = loadElectronConfig();
  const lanUrls = getLanUrls(cfg.port);
  const shareUrl = lanUrls[0] || `http://localhost:${cfg.port}`;
  const dataDir = getPersistentBaseDir();

  const template = [
    {
      label: 'سرور حسابداری مَه (PostgreSQL)',
      submenu: [
        {
          label: `آدرس اشتراک شبکه: ${shareUrl}`,
          enabled: false,
        },
        {
          label: 'کپی آدرس شبکه برای کلاینت‌ها و گوشی‌ها',
          click: () => {
            clipboard.writeText(shareUrl);
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: 'کپی شد',
              message: `آدرس اشتراک شبکه کپی شد:\n${shareUrl}`,
            });
          },
        },
        {
          label: `تغییر پورت سرور شبکه (فعلی: ${cfg.port})...`,
          click: () => openPortConfigDialog(),
        },
        {
          label: 'اجرای خودکار هنگام روشن شدن ویندوز',
          type: 'checkbox',
          checked: Boolean(cfg.autoStartWithOs),
          click: (menuItem) => {
            const enabled = Boolean(menuItem.checked);
            const nextCfg = { ...loadElectronConfig(), autoStartWithOs: enabled };
            saveElectronConfig(nextCfg);
            try {
              app.setLoginItemSettings({ openAtLogin: enabled });
            } catch {
              // ignore on unsupported platforms
            }
            buildAppMenuAndTray();
          },
        },
        { type: 'separator' },
        {
          label: 'باز کردن پوشه دیتابیس PostgreSQL',
          click: () => {
            if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
            shell.openPath(dataDir);
          },
        },
        {
          label: 'راه‌اندازی مجدد سرور محلی',
          click: async () => {
            const current = loadElectronConfig();
            if (current.mode === 'server') {
              await startLocalPostgresServer(current);
              await loadTargetInWindow(current);
              buildAppMenuAndTray();
            }
          },
        },
        { type: 'separator' },
        {
          label: 'خروج کامل از سرور و نرم‌افزار',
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
        { role: 'toggleDevTools', label: 'ابزار توسعه‌دهنده' },
        { type: 'separator' },
        { role: 'resetZoom', label: 'بزرگنمایی پیش‌فرض' },
        { role: 'zoomIn', label: 'بزرگنمایی' },
        { role: 'zoomOut', label: 'کوچک‌نمایی' },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));

  if (!tray) {
    try {
      const iconPath = getAppIconPath();
      const iconImg = iconPath ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
      tray = new Tray(iconImg);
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
    tray.setToolTip(`سرور حسابداری مَه (PostgreSQL - پورت ${cfg.port} - ${shareUrl})`);
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: `سرور حسابداری مَه (پورت ${cfg.port})`, enabled: false },
        { label: shareUrl, enabled: false },
        {
          label: 'کپی آدرس اشتراک شبکه',
          click: () => clipboard.writeText(shareUrl),
        },
        {
          label: 'تغییر پورت سرور...',
          click: () => openPortConfigDialog(),
        },
        { type: 'separator' },
        {
          label: 'نمایش پنجره نرم‌افزار',
          click: () => {
            if (mainWindow) {
              mainWindow.show();
              mainWindow.focus();
            }
          },
        },
        {
          label: 'باز کردن پوشه دیتابیس PostgreSQL',
          click: () => shell.openPath(dataDir),
        },
        { type: 'separator' },
        {
          label: 'خروج کامل از سرور',
          click: () => {
            isQuitting = true;
            app.quit();
          },
        },
      ])
    );
  }
}

function registerIpcHandlers() {
  ipcMain.handle('electron:get-server-status', async () => getCurrentStatusPayload());

  ipcMain.handle('electron:open-data-dir', async () => {
    const dir = getPersistentBaseDir();
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    await shell.openPath(dir);
    return dir;
  });

  ipcMain.handle('electron:set-server-port', async (_event, newPort) => {
    const parsedPort = parseInt(String(newPort), 10);
    if (!Number.isFinite(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      throw new Error('شماره پورت نامعتبر است (باید بین ۱ تا ۶۵۵۳۵ باشد).');
    }
    const cfg = { ...loadElectronConfig(), port: parsedPort };
    saveElectronConfig(cfg);
    if (cfg.mode === 'server') {
      await startLocalPostgresServer(cfg);
      await loadTargetInWindow(cfg);
    }
    buildAppMenuAndTray();
    return getCurrentStatusPayload();
  });

  ipcMain.handle('electron:set-auto-start', async (_event, enabled) => {
    const nextCfg = { ...loadElectronConfig(), autoStartWithOs: Boolean(enabled) };
    saveElectronConfig(nextCfg);
    try {
      app.setLoginItemSettings({ openAtLogin: Boolean(enabled) });
    } catch {
      // ignore
    }
    buildAppMenuAndTray();
    return getCurrentStatusPayload();
  });

  ipcMain.handle('electron:switch-mode', async (_event, { mode, remoteUrl }) => {
    const cfg = loadElectronConfig();
    const nextCfg = {
      ...cfg,
      mode: mode === 'client' ? 'client' : 'server',
      remoteUrl: remoteUrl !== undefined ? String(remoteUrl).trim().replace(/\/+$/, '') : cfg.remoteUrl,
    };
    saveElectronConfig(nextCfg);

    if (nextCfg.mode === 'server') {
      await startLocalPostgresServer(nextCfg);
    } else {
      await ensureServerStopped();
    }
    await loadTargetInWindow(nextCfg);
    buildAppMenuAndTray();
    return getCurrentStatusPayload();
  });

  ipcMain.handle('electron:connect-remote', async (_event, remoteUrl) => {
    const cleanUrl = String(remoteUrl || '').trim().replace(/\/+$/, '');
    if (!/^https?:\/\/[^/\s]+/i.test(cleanUrl)) {
      throw new Error('آدرس سرور باید با http:// یا https:// شروع شود.');
    }
    const nextCfg = { ...loadElectronConfig(), mode: 'client', remoteUrl: cleanUrl };
    saveElectronConfig(nextCfg);
    await ensureServerStopped();
    await loadTargetInWindow(nextCfg);
    buildAppMenuAndTray();
    return getCurrentStatusPayload();
  });

  ipcMain.handle('electron:restart-server', async () => {
    const cfg = loadElectronConfig();
    if (cfg.mode === 'server') {
      await startLocalPostgresServer(cfg);
      await loadTargetInWindow(cfg);
    }
    buildAppMenuAndTray();
    return getCurrentStatusPayload();
  });
}

async function createMainWindow() {
  const cfg = loadElectronConfig();

  if (cfg.mode === 'server') {
    await startLocalPostgresServer(cfg);
  }

  mainWindow = new BrowserWindow({
    width: 1366,
    height: 840,
    minWidth: 1024,
    minHeight: 680,
    title: 'سرور مرکزی حسابداری مَه (PostgreSQL + اشتراک شبکه)',
    icon: getAppIconPath(),
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, 'electron-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.on('close', (e) => {
    const currentCfg = loadElectronConfig();
    if (!isQuitting && currentCfg.mode === 'server' && tray) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  buildAppMenuAndTray();
  await loadTargetInWindow(cfg);
}

const singleInstanceLock = app.requestSingleInstanceLock();
if (!singleInstanceLock) {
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
    registerIpcHandlers();
    try {
      await createMainWindow();
    } catch (err) {
      console.error('[Electron Startup Error]:', err);
      dialog.showErrorBox('خطا در راه‌اندازی سرور PostgreSQL', String(err?.message || err));
    }
  });

  app.on('before-quit', async (e) => {
    if (serverHandle && !isQuitting) {
      isQuitting = true;
      e.preventDefault();
      await ensureServerStopped();
      app.quit();
    } else if (serverHandle) {
      await ensureServerStopped();
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && isQuitting) {
      app.quit();
    }
  });
}
