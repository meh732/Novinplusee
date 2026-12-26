/**
 * Shared Express API & PostgreSQL Synchronization Core ("حسابداری مِه")
 * Used uniformly by:
 *   - server.ts (Development & Full-stack TypeScript production)
 *   - server.js (Linux systemd server)
 *   - server.cjs (Standalone Windows Server & Electron Embedded Server)
 */

const express = require('express');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const JSZip = require('jszip');
const { UnifiedPostgresEngine } = require('./postgres-engine.cjs');
const { mountApiProxyGateway } = require('./api-proxy-gateway.cjs');
const { mountChatGateway } = require('./chat-gateway.cjs');
const {
  defaultCompanySettings,
  defaultFinancialYears,
  defaultChartOfAccounts,
} = require('./default-accounts.cjs');

// Schnorr Public Verification Parameters (Identical to src/utils/offlineLicense.ts)
const P = BigInt('0xe147e4d0a7c0b9ce2ea9eb836247d8c25814009762e2501e2f27b4566ccb876f');
const Q = BigInt('0x70a3f26853e05ce71754f5c1b123ec612c0a004bb171280f1793da2b3665c3b7');
const G = 4n;
const Y = BigInt('0x3399973be8c5a9662f7d312bf8d075ff1ab7ab5f88464722986bd618c17df3b1');

function sha256HexNode(str) {
  return crypto.createHash('sha256').update(String(str), 'utf8').digest('hex');
}

function modPow(base, exp, mod) {
  let res = 1n;
  let b = ((base % mod) + mod) % mod;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) res = (res * b) % mod;
    e >>= 1n;
    b = (b * b) % mod;
  }
  return res;
}

function normalizeDeviceId(deviceId) {
  return String(deviceId || '').trim().toUpperCase().replace(/\s+/g, '');
}

function verifyOfflineLicenseKeyServer(rawLicenseKey, currentDeviceId) {
  const deviceId = normalizeDeviceId(currentDeviceId);
  const cleanKey = String(rawLicenseKey || '').trim().toUpperCase().replace(/\s+/g, '');

  if (!cleanKey.startsWith('MEH1-')) {
    return {
      valid: false,
      deviceId,
      expiryCode: '',
      isPermanent: false,
      expiresAtLabel: '',
      errorMessage: 'فرمت کد فعال‌سازی نامعتبر است (باید با MEH1- شروع شود).',
    };
  }

  const parts = cleanKey.split('-');
  if (parts.length !== 4) {
    return {
      valid: false,
      deviceId,
      expiryCode: '',
      isPermanent: false,
      expiresAtLabel: '',
      errorMessage: 'ساختار کد لایسنس ناقص است.',
    };
  }

  const [, expiryCode, eHexLower, sHexLower] = parts;
  const eHex = eHexLower.toLowerCase();
  const sHex = sHexLower.toLowerCase();

  if (!/^[0-9a-f]{24}$/.test(eHex) || !/^[0-9a-f]{1,64}$/.test(sHex)) {
    return {
      valid: false,
      deviceId,
      expiryCode,
      isPermanent: false,
      expiresAtLabel: '',
      errorMessage: 'امضای دیجیتال کد لایسنس معتبر نیست.',
    };
  }

  try {
    const e = BigInt('0x' + eHex);
    const s = BigInt('0x' + sHex);
    if (e <= 0n || e >= Q || s <= 0n || s >= Q) {
      return {
        valid: false,
        deviceId,
        expiryCode,
        isPermanent: false,
        expiresAtLabel: '',
        errorMessage: 'مقادیر امضای رمزنگاری خارج از دامنه مجاز است.',
      };
    }

    const msg = `${deviceId}|${expiryCode}`;
    const gs = modPow(G, s, P);
    const ye = modPow(Y, e, P);
    const Rv = (gs * ye) % P;
    const evHex = sha256HexNode(`${Rv.toString(16)}|${Y.toString(16)}|${msg}`).slice(0, 24);

    if (evHex.toLowerCase() !== eHex.toLowerCase()) {
      return {
        valid: false,
        deviceId,
        expiryCode,
        isPermanent: false,
        expiresAtLabel: '',
        errorMessage: 'کد فعال‌سازی نامعتبر است یا متعلق به سرور دیگری می‌باشد.',
      };
    }

    if (expiryCode !== 'PERM') {
      if (!/^\d{8}$/.test(expiryCode)) {
        return {
          valid: false,
          deviceId,
          expiryCode,
          isPermanent: false,
          expiresAtLabel: '',
          errorMessage: 'کد تاریخ انقضای لایسنس نامعتبر است.',
        };
      }
      const year = parseInt(expiryCode.slice(0, 4), 10);
      const month = parseInt(expiryCode.slice(4, 6), 10);
      const day = parseInt(expiryCode.slice(6, 8), 10);
      const expDate = new Date(year, month - 1, day, 23, 59, 59);
      if (Date.now() > expDate.getTime()) {
        return {
          valid: false,
          deviceId,
          expiryCode,
          isPermanent: false,
          expiresAtLabel: expDate.toLocaleDateString('fa-IR'),
          errorMessage: `مهلت اعتبار این لایسنس در تاریخ ${expDate.toLocaleDateString('fa-IR')} به پایان رسیده است.`,
        };
      }
      return {
        valid: true,
        deviceId,
        expiryCode,
        isPermanent: false,
        expiresAtLabel: `معتبر تا ${expDate.toLocaleDateString('fa-IR')}`,
      };
    }

    return {
      valid: true,
      deviceId,
      expiryCode: 'PERM',
      isPermanent: true,
      expiresAtLabel: 'لایسنس دائمی (مادام‌العمر)',
    };
  } catch {
    return {
      valid: false,
      deviceId,
      expiryCode: '',
      isPermanent: false,
      expiresAtLabel: '',
      errorMessage: 'خطا در بررسی امضای دیجیتال لایسنس.',
    };
  }
}

function buildLicenseStatusPayload(serverLicenseState, allowPreviewShortcut = false) {
  const srvId = normalizeDeviceId(serverLicenseState?.serverDeviceId || '');
  const rawKey = String(serverLicenseState?.licenseKey || '').trim().toUpperCase().replace(/\s+/g, '');

  if (serverLicenseState?.activated && rawKey.startsWith('MEH1-')) {
    const verified = verifyOfflineLicenseKeyServer(rawKey, srvId);
    if (verified.valid) {
      return {
        activated: true,
        serverDeviceId: srvId,
        activatedDeviceId: srvId,
        licenseKey: rawKey,
        licenseInfo: verified,
      };
    }
  }

  // Only AI Studio preview container (.run.app) may use SERVER-ACTIVATED preview shortcut
  if (
    allowPreviewShortcut &&
    serverLicenseState?.activated &&
    rawKey === 'SERVER-ACTIVATED'
  ) {
    const targetId = normalizeDeviceId(serverLicenseState.activatedDeviceId || srvId);
    return {
      activated: true,
      serverDeviceId: srvId,
      activatedDeviceId: targetId,
      licenseKey: 'SERVER-ACTIVATED',
      licenseInfo: {
        valid: true,
        deviceId: targetId,
        expiryCode: 'PERM',
        isPermanent: true,
        expiresAtLabel: 'فعال‌شده در محیط پیش‌نمایش',
      },
    };
  }

  return {
    activated: false,
    serverDeviceId: srvId,
    activatedDeviceId: srvId,
    licenseKey: null,
    licenseInfo: {
      valid: false,
      deviceId: srvId,
      expiryCode: '',
      isPermanent: false,
      expiresAtLabel: '',
    },
  };
}

function getLanUrls(port) {
  const urls = [];
  try {
    const ifaces = os.networkInterfaces();
    for (const name of Object.keys(ifaces)) {
      const list = ifaces[name] || [];
      for (const info of list) {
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

function addFolderToZip(zip, folderPath) {
  if (!fs.existsSync(folderPath)) return;
  const items = fs.readdirSync(folderPath);
  for (const item of items) {
    if (item === 'node_modules' || item === '.git' || item === 'target' || item === 'dist') continue;
    const fullPath = path.join(folderPath, item);
    const stat = fs.statSync(fullPath);
    if (stat.isDirectory()) {
      const folderZip = zip.folder(item);
      if (folderZip) addFolderToZip(folderZip, fullPath);
    } else {
      zip.file(item, fs.readFileSync(fullPath));
    }
  }
}

async function setupAccountingServerCore(app, options = {}) {
  const port = Number(options.port || process.env.PORT || 3000);
  const appRoot = options.appRoot || process.cwd();

  const mergedDefaultSeed = options.defaultSeed
    ? {
        settings: options.defaultSeed.settings || defaultCompanySettings,
        financialYears: options.defaultSeed.financialYears || defaultFinancialYears,
        accounts:
          Array.isArray(options.defaultSeed.accounts) && options.defaultSeed.accounts.length > 0
            ? options.defaultSeed.accounts
            : defaultChartOfAccounts,
        contacts: options.defaultSeed.contacts || [],
        bankAccounts: options.defaultSeed.bankAccounts || [],
        categories: options.defaultSeed.categories || [],
        products: options.defaultSeed.products || [],
        vouchers: options.defaultSeed.vouchers || [],
        invoices: options.defaultSeed.invoices || [],
        expenses: options.defaultSeed.expenses || [],
        cheques: options.defaultSeed.cheques || [],
        financialTransactions: options.defaultSeed.financialTransactions || [],
        warehouses: options.defaultSeed.warehouses || [],
        fabricLabels: options.defaultSeed.fabricLabels || [],
        dispatchOrders: options.defaultSeed.dispatchOrders || [],
        paymentApprovals: options.defaultSeed.paymentApprovals || [],
      }
    : {
        settings: defaultCompanySettings,
        financialYears: defaultFinancialYears,
        accounts: defaultChartOfAccounts,
        contacts: [],
        bankAccounts: [],
        categories: [],
        products: [],
        vouchers: [],
        invoices: [],
        expenses: [],
        cheques: [],
        financialTransactions: [],
        warehouses: [],
        fabricLabels: [],
        dispatchOrders: [],
        paymentApprovals: [],
      };

  const pgEngine = new UnifiedPostgresEngine({
    dataDir: options.dataDir,
    pgDataDir: options.pgDataDir,
    defaultSeed: mergedDefaultSeed,
  });

  await pgEngine.init();

  // Disable Express server fingerprint header
  app.disable('x-powered-by');

  const isAiStudioRuntime =
    process.env.DISABLE_HMR === 'true' ||
    Boolean(process.env.K_SERVICE) ||
    Boolean(process.env.APP_URL && process.env.APP_URL.includes('run.app'));

  // Parse optional explicit CORS allowlist
  const explicitCorsOrigins = new Set(
    String(process.env.ALLOWED_CORS_ORIGINS || '')
      .split(/[,;\s]+/)
      .map((s) => s.trim().replace(/\/+$/, '').toLowerCase())
      .filter(Boolean)
  );

  // Per-IP global API rate limiter (sliding 60s window)
  const apiRateBuckets = new Map();
  const apiRateCleanup = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of apiRateBuckets.entries()) {
      if (now - v.start > 120000) apiRateBuckets.delete(k);
    }
  }, 60000);
  if (apiRateCleanup.unref) apiRateCleanup.unref();

  function enforceApiRateLimit(req, res, next) {
    if (!req.path.startsWith('/api/')) return next();
    const ip = req.ip || req.socket?.remoteAddress || 'local';
    const isTight =
      req.path.startsWith('/api/auth/') ||
      req.path.startsWith('/api/bot-') ||
      req.path.startsWith('/api/license');
    const maxReq = isTight ? 60 : 300;
    const key = `${ip}:${isTight ? 'tight' : 'std'}`;
    const now = Date.now();
    const rec = apiRateBuckets.get(key);
    if (!rec || now - rec.start >= 60000) {
      apiRateBuckets.set(key, { count: 1, start: now });
      return next();
    }
    if (rec.count >= maxReq) {
      res.status(429).json({ ok: false, error: 'تعداد درخواست‌ها بیش از حد مجاز است. کمی بعد تلاش کنید.' });
      return;
    }
    rec.count += 1;
    return next();
  }

  // Strict Security Headers, No-Wildcard CORS & No-Cache for API routes
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=()');
    if (req.secure || req.get('x-forwarded-proto') === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    const isAllowedOriginValue = (originVal) => {
      if (!originVal) return false;
      const host = String(req.get('host') || '');
      const fwdHost = String(req.get('x-forwarded-host') || '');
      const isSameHost =
        originVal === `http://${host}` ||
        originVal === `https://${host}` ||
        (fwdHost && (originVal === `https://${fwdHost}` || originVal === `http://${fwdHost}`));
      const isLanOrigin =
        /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/i.test(
          originVal
        );
      const isAllowlisted = explicitCorsOrigins.has(originVal.toLowerCase());
      return Boolean(isSameHost || isLanOrigin || isAllowlisted);
    };

    const reqOrigin = String(req.headers.origin || '').trim().replace(/\/+$/, '');
    if (reqOrigin && req.path.startsWith('/api/') && isAllowedOriginValue(reqOrigin)) {
      res.header('Access-Control-Allow-Origin', reqOrigin);
      res.header('Access-Control-Allow-Credentials', 'true');
      res.header('Vary', 'Origin');
    }

    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.header(
      'Access-Control-Allow-Headers',
      'Origin, X-Requested-With, Content-Type, Accept, Authorization, X-Client-Id, X-API-Key'
    );
    if (req.path.startsWith('/api/')) {
      res.header('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.header('Pragma', 'no-cache');
      res.header('Expires', '0');
    }
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  app.use(enforceApiRateLimit);
  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));

  // ==================== Server-Authoritative License Gate (Production) ====================
  let cachedLicenseGate = { checkedAt: 0, activated: false };
  function invalidateLicenseGateCache() {
    cachedLicenseGate = { checkedAt: 0, activated: false };
  }
  async function isServerCryptographicallyLicensed() {
    if (isAiStudioRuntime) return true;
    const now = Date.now();
    if (now - cachedLicenseGate.checkedAt < 3000) {
      return cachedLicenseGate.activated;
    }
    const lic = await pgEngine.getLicenseRecord();
    const payload = buildLicenseStatusPayload(lic, false);
    cachedLicenseGate = { checkedAt: now, activated: Boolean(payload.activated) };
    return cachedLicenseGate.activated;
  }

  app.use(async (req, res, next) => {
    if (!req.path.startsWith('/api/')) return next();
    if (req.path === '/api/health' || req.path === '/api/license') return next();
    if (isAiStudioRuntime) return next();
    try {
      const ok = await isServerCryptographicallyLicensed();
      if (!ok) {
        res.status(403).json({
          ok: false,
          code: 'LICENSE_REQUIRED',
          error: 'سرور مرکزی هنوز با کد لایسنس معتبر فعال‌سازی نشده است.',
        });
        return;
      }
      next();
    } catch {
      res.status(503).json({
        ok: false,
        code: 'LICENSE_CHECK_ERROR',
        error: 'خطا در بررسی وضعیت لایسنس سرور.',
      });
    }
  });

  // ==================== Auth Helpers & Single-Use SSE Ticket Store ====================
  const sseTickets = new Map();
  const sseTicketCleanup = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of sseTickets.entries()) {
      if (v.expiresAt < now) sseTickets.delete(k);
    }
  }, 30000);
  if (sseTicketCleanup.unref) sseTicketCleanup.unref();

  const PWA_SESSION_COOKIE_NAME = 'meh_pwa_session';

  function isOriginTrustedForCookie(req) {
    const reqOrigin = String(req.headers.origin || '').trim().replace(/\/+$/, '');
    if (!reqOrigin) return true;
    const host = String(req.get('host') || '');
    const fwdHost = String(req.get('x-forwarded-host') || '');
    const isSameHost =
      reqOrigin === `http://${host}` ||
      reqOrigin === `https://${host}` ||
      (fwdHost && (reqOrigin === `https://${fwdHost}` || reqOrigin === `http://${fwdHost}`));
    const isLanOrigin =
      /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/i.test(
        reqOrigin
      );
    const isAllowlisted = explicitCorsOrigins.has(reqOrigin.toLowerCase());
    return Boolean(isSameHost || isLanOrigin || isAllowlisted);
  }

  function extractPwaSessionCookie(req) {
    const rawCookie = String(req.headers.cookie || '');
    if (!rawCookie) return '';
    const parts = rawCookie.split(';');
    for (const part of parts) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      const key = part.slice(0, idx).trim();
      if (key === PWA_SESSION_COOKIE_NAME) {
        try {
          return decodeURIComponent(part.slice(idx + 1).trim());
        } catch {
          return '';
        }
      }
    }
    return '';
  }

  function buildPwaCookieHeader(req, token, maxAgeSec) {
    const isHttps = Boolean(req.secure || String(req.get('x-forwarded-proto') || '').includes('https'));
    const attrs = [
      `${PWA_SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
      'Path=/',
      'HttpOnly',
      `Max-Age=${maxAgeSec}`,
    ];
    if (isHttps) {
      attrs.push('Secure', 'SameSite=None', 'Partitioned');
    } else {
      attrs.push('SameSite=Lax');
    }
    return attrs.join('; ');
  }

  function setPwaSessionCookie(req, res, token) {
    res.append('Set-Cookie', buildPwaCookieHeader(req, token, 30 * 24 * 60 * 60));
  }

  function clearPwaSessionCookie(req, res) {
    res.append('Set-Cookie', buildPwaCookieHeader(req, '', 0));
  }

  function extractBearerToken(req) {
    const authHeader = String(req.headers.authorization || '');
    if (authHeader.toLowerCase().startsWith('bearer ')) {
      return authHeader.slice(7).trim();
    }
    return '';
  }

  async function resolveRequestUser(req) {
    const token = extractBearerToken(req);
    if (!token || token.startsWith('meh_live_')) return null;
    return await pgEngine.verifySessionToken(token);
  }

  async function requireAuthenticatedUser(req, res) {
    const status = await pgEngine.getAuthStatus();
    if (!status.hasUsers) {
      res.status(401).json({ ok: false, error: 'ابتدا حساب مدیر کل را در صفحه ورود ایجاد کنید.' });
      return null;
    }
    const user = await resolveRequestUser(req);
    if (!user) {
      res.status(401).json({ ok: false, error: 'نشست کاربری نامعتبر یا منقضی شده است. لطفاً وارد شوید.' });
      return null;
    }
    return user;
  }

  async function requireAdminOnly(req, res) {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return null;
    if (user.role !== 'admin') {
      res.status(403).json({ ok: false, error: 'این عملیات فقط برای مدیر کل سامانه مجاز است.' });
      return null;
    }
    return user;
  }

  function sanitizeSnapshotForUser(snapshot, user) {
    if (!snapshot || typeof snapshot !== 'object') return snapshot;
    if (user && user.role === 'admin') return snapshot;
    const copy = { ...snapshot };
    if (copy.settings && typeof copy.settings === 'object') {
      copy.settings = { ...copy.settings };
      if (copy.settings.botBackup && typeof copy.settings.botBackup === 'object') {
        copy.settings.botBackup = {
          ...copy.settings.botBackup,
          telegramBotToken: copy.settings.botBackup.telegramBotToken ? '••••••••' : '',
          baleBotToken: copy.settings.botBackup.baleBotToken ? '••••••••' : '',
        };
      }
    }
    return copy;
  }

  const sseClients = new Set();

  function broadcastDatabaseUpdate(updatedDb, senderClientId, meta = {}) {
    for (const entry of sseClients) {
      try {
        const safeDb = sanitizeSnapshotForUser(updatedDb, entry.user);
        const payload = JSON.stringify({
          type: 'sync',
          version: updatedDb.version,
          seqId: updatedDb.seqId || meta.seqId || 0,
          lastUpdated: updatedDb.lastUpdated,
          senderClientId: senderClientId || null,
          mergedConcurrent: Boolean(meta.mergedConcurrent),
          data: safeDb,
        });
        entry.res.write(`event: sync\ndata: ${payload}\n\n`);
      } catch {
        sseClients.delete(entry);
      }
    }
  }

  function broadcastLicenseUpdate(licRecord) {
    const payload = JSON.stringify(buildLicenseStatusPayload(licRecord, isAiStudioRuntime));
    for (const entry of sseClients) {
      try {
        entry.res.write(`event: license\ndata: ${payload}\n\n`);
      } catch {
        sseClients.delete(entry);
      }
    }
  }

  function broadcastChatEvent(memberUserIds, eventPayload) {
    const allowedSet = new Set((memberUserIds || []).map((id) => String(id)));
    if (allowedSet.size === 0) return;
    const serialized = JSON.stringify(eventPayload);
    for (const entry of sseClients) {
      if (!entry.user || !allowedSet.has(String(entry.user.id))) continue;
      try {
        entry.res.write(`event: chat\ndata: ${serialized}\n\n`);
      } catch {
        sseClients.delete(entry);
      }
    }
  }

  // Start server-side PostgreSQL bot backup scheduler & interactive RBAC bot listener unless explicitly disabled (e.g. unit tests)
  if (options.enableBotScheduler !== false) {
    pgEngine.startBotBackupScheduler((updated) => {
      if (updated && updated.data) {
        broadcastDatabaseUpdate(updated.data, 'server_bot_scheduler', {
          seqId: updated.seqId,
          mergedConcurrent: updated.mergedConcurrent,
        });
      }
    });
    pgEngine.startInteractiveBotListener();
  }

  // 1. Health check & Server Info
  app.get('/api/health', async (req, res) => {
    try {
      const [ver, lic] = await Promise.all([pgEngine.getVersionInfo(), pgEngine.getLicenseRecord()]);
      res.json({
        status: 'ok',
        dbEngine: pgEngine.mode,
        pgDataDir: pgEngine.mode === 'postgresql-embedded' ? pgEngine.pgDataDir : 'external-postgres',
        version: ver.version,
        seqId: ver.seqId,
        lastUpdated: ver.lastUpdated,
        connectedClients: sseClients.size,
        financialYear: ver.financialYear,
        license: buildLicenseStatusPayload(lic, isAiStudioRuntime),
        lanUrls: getLanUrls(port),
        serverTime: new Date().toISOString(),
      });
    } catch (err) {
      res.status(500).json({ status: 'error', error: err.message });
    }
  });

  // 1.5 Central Server License Status & Activation
  app.get('/api/license', async (req, res) => {
    try {
      const lic = await pgEngine.getLicenseRecord();
      res.json(buildLicenseStatusPayload(lic, isAiStudioRuntime));
    } catch (err) {
      res.status(500).json({ activated: false, errorMessage: err.message });
    }
  });

  app.post('/api/license', async (req, res) => {
    try {
      const currentLic = await pgEngine.getLicenseRecord();
      const { licenseKey, deviceId, preActivatedBrowser } = req.body || {};
      const cleanKey = String(licenseKey || '').trim().toUpperCase().replace(/\s+/g, '');

      if (!cleanKey) {
        res.status(400).json({ valid: false, errorMessage: 'لطفاً کد لایسنس فعال‌سازی را وارد نمایید.' });
        return;
      }

      // Only allow browser pre-activation shortcut in AI Studio preview runtime (never on production servers)
      if (preActivatedBrowser && cleanKey === 'SERVER-ACTIVATED' && isAiStudioRuntime) {
        const targetId = deviceId ? normalizeDeviceId(String(deviceId)) : currentLic.serverDeviceId;
        const saved = await pgEngine.saveLicenseRecord({
          serverDeviceId: currentLic.serverDeviceId,
          activated: true,
          activatedDeviceId: targetId,
          licenseKey: 'SERVER-ACTIVATED',
          activatedAt: new Date().toISOString(),
        });
        invalidateLicenseGateCache();
        broadcastLicenseUpdate(saved);
        res.json(buildLicenseStatusPayload(saved, isAiStudioRuntime));
        return;
      }

      // Strictly verify the Schnorr signature against THIS server's hardware ID only
      const serverDevId = normalizeDeviceId(currentLic.serverDeviceId);
      const check = verifyOfflineLicenseKeyServer(cleanKey, serverDevId);
      if (check.valid) {
        const saved = await pgEngine.saveLicenseRecord({
          serverDeviceId: serverDevId,
          activated: true,
          activatedDeviceId: serverDevId,
          licenseKey: cleanKey,
          activatedAt: new Date().toISOString(),
        });
        invalidateLicenseGateCache();
        broadcastLicenseUpdate(saved);
        res.json({
          valid: true,
          activated: true,
          serverDeviceId: saved.serverDeviceId,
          activatedDeviceId: serverDevId,
          licenseKey: cleanKey,
          licenseInfo: check,
        });
        return;
      }

      res.status(400).json({
        valid: false,
        activated: false,
        serverDeviceId: serverDevId,
        errorMessage: check.errorMessage || 'کد لایسنس وارد شده نامعتبر است یا متعلق به این سرور نمی‌باشد.',
      });
    } catch (err) {
      console.error('[Server License] Error activating license:', err);
      res.status(500).json({
        valid: false,
        errorMessage: 'خطا در ثبت لایسنس روی پایگاه‌داده PostgreSQL.',
      });
    }
  });

  // 2. Authenticated Real-time Server-Sent Events (SSE) via Single-Use 60s Ticket
  app.post('/api/events/ticket', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    const ticket = crypto.randomBytes(24).toString('hex');
    sseTickets.set(ticket, {
      user,
      expiresAt: Date.now() + 60 * 1000,
    });
    res.json({ ok: true, ticket });
  });

  app.get('/api/events', async (req, res) => {
    const ticketParam = String(req.query.ticket || '').trim();
    const ticketData = ticketParam ? sseTickets.get(ticketParam) : null;
    if (ticketParam) sseTickets.delete(ticketParam);

    if (!ticketData || ticketData.expiresAt < Date.now() || !ticketData.user) {
      res.status(401).json({ ok: false, error: 'بلیط اتصال زنده نامعتبر یا منقضی شده است.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    try {
      const ver = await pgEngine.getVersionInfo();
      res.write(
        `event: connected\ndata: ${JSON.stringify({
          status: 'connected',
          dbEngine: pgEngine.mode,
          version: ver.version,
          seqId: ver.seqId,
          lastUpdated: ver.lastUpdated,
        })}\n\n`
      );
    } catch {
      res.write(`event: connected\ndata: ${JSON.stringify({ status: 'connected', version: 1 })}\n\n`);
    }

    const clientEntry = { res, user: ticketData.user };
    sseClients.add(clientEntry);

    const heartbeat = setInterval(() => {
      try {
        res.write(': heartbeat\n\n');
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(clientEntry);
      }
    }, 10000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(clientEntry);
    });
  });

  // 3. Version polling fallback (authenticated)
  app.get('/api/version', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    try {
      const ver = await pgEngine.getVersionInfo();
      res.json({
        ...ver,
        dbEngine: pgEngine.mode,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // 4. Full company snapshot from PostgreSQL (authenticated + role-sanitized)
  app.get('/api/data', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    try {
      const snapshot = await pgEngine.getDatabaseSnapshot();
      res.json({
        ...sanitizeSnapshotForUser(snapshot, user),
        dbEngine: pgEngine.mode,
      });
    } catch (err) {
      console.error('[PostgreSQL GET /api/data] Error:', err);
      res.status(500).json({ error: 'Failed to load company database from PostgreSQL' });
    }
  });

  // 5. ACID-safe ordered multi-client merge sync (authenticated + write permission check)
  app.post('/api/data', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    const canWrite =
      user.role === 'admin' ||
      user.permissions?.canCreate ||
      user.permissions?.canEdit ||
      user.permissions?.canDelete;
    if (!canWrite) {
      res.status(403).json({ ok: false, error: 'حساب شما فقط دسترسی مشاهده دارد.' });
      return;
    }

    try {
      const incoming = req.body;
      if (!incoming || typeof incoming !== 'object') {
        res.status(400).json({ error: 'Invalid payload' });
        return;
      }

      const senderClientId = String(req.headers['x-client-id'] || incoming.senderClientId || 'unknown_client');
      const clientTimestamp = incoming.clientTimestamp || new Date().toISOString();

      const cleanIncoming = { ...incoming };
      delete cleanIncoming.senderClientId;
      delete cleanIncoming.license;

      // Preserve stored bot tokens when a non-admin saves settings with masked tokens
      if (user.role !== 'admin' && cleanIncoming.settings?.botBackup) {
        const currentSnap = await pgEngine.getDatabaseSnapshot();
        const existingBot = currentSnap?.settings?.botBackup || {};
        cleanIncoming.settings = {
          ...cleanIncoming.settings,
          botBackup: {
            ...existingBot,
          },
        };
      }

      const result = await pgEngine.applyDatabaseUpdate(cleanIncoming, {
        senderClientId,
        clientTimestamp,
      });

      broadcastDatabaseUpdate(result.data, senderClientId, {
        seqId: result.seqId,
        mergedConcurrent: result.mergedConcurrent,
      });

      res.json({
        success: true,
        dbEngine: pgEngine.mode,
        version: result.version,
        seqId: result.seqId,
        lastUpdated: result.lastUpdated,
        mergedConcurrent: result.mergedConcurrent,
        data: sanitizeSnapshotForUser(result.data, user),
        message: 'Database committed to PostgreSQL and broadcasted successfully.',
      });
    } catch (err) {
      console.error('[PostgreSQL POST /api/data] Error:', err);
      res.status(500).json({ error: 'Failed to commit update to PostgreSQL database' });
    }
  });

  // 5.5 Granular entity mutation (authenticated + granular permission check)
  app.post('/api/mutate', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    try {
      const { collection, action, item, id, clientTimestamp } = req.body || {};
      const act = action || 'upsert';
      if (user.role !== 'admin') {
        if (act === 'delete' && !user.permissions?.canDelete) {
          res.status(403).json({ ok: false, error: 'مجوز حذف ندارید.' });
          return;
        }
        if (act !== 'delete' && !user.permissions?.canCreate && !user.permissions?.canEdit) {
          res.status(403).json({ ok: false, error: 'مجوز ثبت یا ویرایش ندارید.' });
          return;
        }
      }
      const clientId = String(req.headers['x-client-id'] || req.body?.clientId || 'unknown_client');
      const result = await pgEngine.mutateEntity({
        collection,
        action: act,
        item,
        id,
        clientId,
        clientTimestamp,
      });

      broadcastDatabaseUpdate(result.data, clientId, { seqId: result.seqId });
      res.json({
        success: true,
        dbEngine: pgEngine.mode,
        version: result.version,
        seqId: result.seqId,
        lastUpdated: result.lastUpdated,
        data: sanitizeSnapshotForUser(result.data, user),
      });
    } catch (err) {
      console.error('[PostgreSQL POST /api/mutate] Error:', err);
      res.status(400).json({ success: false, error: err.message });
    }
  });

  // 5.6 Chronological Sync Mutation Log (authenticated)
  app.get('/api/sync-log', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    try {
      const logs = await pgEngine.getSyncLog(req.query.limit || 50);
      res.json({ ok: true, dbEngine: pgEngine.mode, logs });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 5.5 Standalone Management Yarn & Weaver Tracking (strictly isolated from accounting & P&L)
  const weavingFilePath = path.join(pgEngine.dataDir || path.join(appRoot, 'data'), 'weaving-ledger.json');

  const readWeavingStore = () => {
    try {
      if (fs.existsSync(weavingFilePath)) {
        const raw = fs.readFileSync(weavingFilePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return {
            weavers: Array.isArray(parsed.weavers) ? parsed.weavers : [],
            transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
            updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
          };
        }
      }
    } catch (err) {
      console.error('[Weaving Store] Read warning:', err.message);
    }
    return { weavers: [], transactions: [], updatedAt: new Date().toISOString() };
  };

  app.get('/api/weaving', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    res.json({ ok: true, data: readWeavingStore() });
  });

  app.post('/api/weaving', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    const canWrite =
      user.role === 'admin' ||
      user.role === 'manager' ||
      user.permissions?.canCreate ||
      user.permissions?.canEdit;
    if (!canWrite) {
      res.status(403).json({ ok: false, error: 'دسترسی ویرایش گزارش بافندگی ندارید.' });
      return;
    }
    try {
      const body = req.body || {};
      const nextStore = {
        weavers: Array.isArray(body.weavers) ? body.weavers : [],
        transactions: Array.isArray(body.transactions) ? body.transactions : [],
        updatedAt: new Date().toISOString(),
      };
      const dir = path.dirname(weavingFilePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const tmpPath = `${weavingFilePath}.tmp.${Date.now()}`;
      fs.writeFileSync(tmpPath, JSON.stringify(nextStore, null, 2), 'utf8');
      fs.renameSync(tmpPath, weavingFilePath);
      res.json({ ok: true, data: nextStore });
    } catch (err) {
      console.error('[Weaving Store] Save error:', err);
      res.status(500).json({ ok: false, error: 'خطا در ذخیره اطلاعات نخ و بافندگی' });
    }
  });

  // 5.5.1 Warehouse Inbound Receipts (Scale) & Inter-Warehouse Transfers (atomic persistence)
  const warehouseOpsFilePath = path.join(pgEngine.dataDir || path.join(appRoot, 'data'), 'warehouse-ops.json');

  const readWarehouseOpsStore = () => {
    try {
      if (fs.existsSync(warehouseOpsFilePath)) {
        const raw = fs.readFileSync(warehouseOpsFilePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return {
            receipts: Array.isArray(parsed.receipts) ? parsed.receipts : [],
            transfers: Array.isArray(parsed.transfers) ? parsed.transfers : [],
            consumedBarcodes: Array.isArray(parsed.consumedBarcodes) ? parsed.consumedBarcodes : [],
            updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
          };
        }
      }
    } catch (err) {
      console.error('[WarehouseOps Store] Read warning:', err.message);
    }
    return { receipts: [], transfers: [], consumedBarcodes: [], updatedAt: new Date().toISOString() };
  };

  app.get('/api/warehouse-ops', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    res.json({ ok: true, data: readWarehouseOpsStore() });
  });

  app.post('/api/warehouse-ops', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    const canWrite =
      user.role === 'admin' ||
      user.role === 'warehouse' ||
      user.role === 'warehouse_clerk' ||
      user.permissions?.canManageWarehouses ||
      user.permissions?.canCreate ||
      user.permissions?.canEdit;
    if (!canWrite) {
      res.status(403).json({ ok: false, error: 'دسترسی ثبت رسید یا حواله انبار ندارید.' });
      return;
    }
    try {
      const body = req.body || {};
      const existing = readWarehouseOpsStore();
      const mergedConsumedMap = new Map();
      if (!body.replaceConsumedBarcodes) {
        for (const rec of existing.consumedBarcodes) {
          if (rec && rec.normalizedCode) mergedConsumedMap.set(rec.normalizedCode, rec);
        }
      }
      if (Array.isArray(body.consumedBarcodes)) {
        for (const rec of body.consumedBarcodes) {
          if (rec && rec.normalizedCode) mergedConsumedMap.set(rec.normalizedCode, rec);
        }
      }
      const nextStore = {
        receipts: Array.isArray(body.receipts) ? body.receipts : existing.receipts,
        transfers: Array.isArray(body.transfers) ? body.transfers : existing.transfers,
        consumedBarcodes: Array.from(mergedConsumedMap.values()),
        updatedAt: new Date().toISOString(),
      };
      const dir = path.dirname(warehouseOpsFilePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const tmpPath = `${warehouseOpsFilePath}.tmp.${Date.now()}`;
      fs.writeFileSync(tmpPath, JSON.stringify(nextStore, null, 2), 'utf8');
      fs.renameSync(tmpPath, warehouseOpsFilePath);
      res.json({ ok: true, data: nextStore });
    } catch (err) {
      console.error('[WarehouseOps Store] Save error:', err);
      res.status(500).json({ ok: false, error: 'خطا در ذخیره رسیدها و حواله‌های انبار' });
    }
  });

  // 6. Reset database transactional records in PostgreSQL (admin or backup/yearEnd permission only)
  app.post('/api/reset', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    if (user.role !== 'admin' && !user.permissions?.canManageBackupAndYearEnd) {
      res.status(403).json({ ok: false, error: 'بازنشانی پایگاه‌داده فقط برای مدیر کل مجاز است.' });
      return;
    }
    try {
      const senderClientId = String(req.headers['x-client-id'] || req.body?.senderClientId || 'system_reset');
      const result = await pgEngine.resetTransactionalData(mergedDefaultSeed.accounts, senderClientId);

      broadcastDatabaseUpdate(result.data, senderClientId, { seqId: result.seqId });
      res.json({
        success: true,
        dbEngine: pgEngine.mode,
        version: result.version,
        seqId: result.seqId,
        data: sanitizeSnapshotForUser(result.data, user),
      });
    } catch (err) {
      console.error('[PostgreSQL POST /api/reset] Error:', err);
      res.status(500).json({ error: 'Failed to reset PostgreSQL database' });
    }
  });

  // 6.5 PostgreSQL-logged Bot Backup Proxy (admin or backup permission only)
  app.post('/api/bot-backup', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    if (user.role !== 'admin' && !user.permissions?.canManageBackupAndYearEnd) {
      res.status(403).json({ ok: false, description: 'مجوز ارسال بکاپ به ربات را ندارید.' });
      return;
    }
    try {
      const { platform, botToken, chatId, backupJSONString, companyName, triggerSource } = req.body || {};
      const result = await pgEngine.dispatchBotBackup({
        platform,
        botToken,
        chatId,
        backupJSONString,
        companyName,
        triggerSource: triggerSource || 'manual',
      });
      if (!result || (!result.ok && result.description === 'پارامترهای ارسالی ناقص است.')) {
        res.status(400).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      console.error('[Server Bot Backup] Error:', err);
      res.status(500).json({
        ok: false,
        description: err?.message || 'خطا در ارتباط سرور با پیام‌رسان',
      });
    }
  });

  app.get('/api/bot-backup/logs', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    if (user.role !== 'admin' && !user.permissions?.canManageBackupAndYearEnd) {
      res.status(403).json({ ok: false, error: 'مجوز مشاهده تاریخچه بکاپ ربات را ندارید.' });
      return;
    }
    try {
      const logs = await pgEngine.getBotBackupLogs(req.query.limit || 50);
      res.json({ ok: true, logs });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 6.6 PostgreSQL-logged Bot Document & Message Proxy (strict proxy mode — server reads stored bot token if masked)
  app.post('/api/bot-send', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    const canSend =
      user.role === 'admin' ||
      user.permissions?.canCreate ||
      user.permissions?.canExportReports ||
      user.permissions?.canManageWarehouses;
    if (!canSend) {
      res.status(403).json({ ok: false, description: 'مجوز ارسال پیام از طریق ربات را ندارید.' });
      return;
    }
    try {
      const {
        platform,
        botToken,
        chatId,
        caption,
        documentContent,
        documentBase64,
        imageBase64,
        fileName,
        mimeType,
        replyMarkup,
        triggerSource,
      } = req.body || {};

      let resolvedToken = String(botToken || '').trim();
      if (!resolvedToken || resolvedToken.includes('••')) {
        const snap = await pgEngine.getDatabaseSnapshot();
        resolvedToken =
          platform === 'bale'
            ? String(snap?.settings?.botBackup?.baleBotToken || '').trim()
            : String(snap?.settings?.botBackup?.telegramBotToken || '').trim();
      }

      const result = await pgEngine.dispatchBotDocument({
        platform,
        botToken: resolvedToken,
        chatId,
        caption,
        documentContent,
        documentBase64,
        imageBase64,
        fileName,
        mimeType: mimeType || (imageBase64 ? 'image/png' : documentBase64 ? 'application/pdf' : 'text/html'),
        replyMarkup,
        triggerSource: triggerSource || 'dispatch_workflow',
      });

      if (!result || (!result.ok && result.description === 'پارامترهای ارسال پیام یا فایل به ربات ناقص است.')) {
        res.status(400).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      console.error('[Server Bot Send] Error:', err);
      res.status(500).json({
        ok: false,
        description: err?.message || 'خطا در ارسال پیام/فایل به ربات پیام‌رسان',
      });
    }
  });

  // 6.7 Cache crisp browser-rendered PDFs on server for instant bot replies
  app.post('/api/bot-report-cache', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    const allowed =
      user.role === 'admin' ||
      user.permissions?.canExportReports ||
      user.permissions?.canCreate;
    if (!allowed) {
      res.status(403).json({ ok: false, error: 'مجوز بروزرسانی حافظه موقت گزارش‌های ربات را ندارید.' });
      return;
    }
    try {
      const { cacheKey, fileName, pdfBase64 } = req.body || {};
      const ok = pgEngine.cacheBotPdf({ cacheKey, fileName, pdfBase64 });
      if (!ok) {
        res.status(400).json({ ok: false, error: 'داده PDF یا کلید گزارش نامعتبر است.' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || 'خطا در ذخیره موقت PDF' });
    }
  });

  // ==================== Auth Helpers & Login Rate Limit ====================
  const loginAttempts = new Map();
  const MAX_LOGIN_ATTEMPTS = 15;
  const LOGIN_WINDOW_MS = 15 * 60 * 1000;

  function checkLoginRateLimit(key) {
    const now = Date.now();
    const rec = loginAttempts.get(key);
    if (!rec || now - rec.firstAt > LOGIN_WINDOW_MS) {
      return { allowed: true };
    }
    if (rec.count >= MAX_LOGIN_ATTEMPTS) {
      return { allowed: false };
    }
    return { allowed: true };
  }

  function recordFailedLogin(key) {
    const now = Date.now();
    const rec = loginAttempts.get(key);
    if (!rec || now - rec.firstAt > LOGIN_WINDOW_MS) {
      loginAttempts.set(key, { count: 1, firstAt: now });
    } else {
      rec.count += 1;
    }
  }

  function clearFailedLogin(key) {
    loginAttempts.delete(key);
  }

  async function requireAdminOrUserManager(req, res) {
    const status = await pgEngine.getAuthStatus();
    if (!status.hasUsers) {
      res.status(401).json({ ok: false, error: 'ابتدا حساب مدیر کل را ایجاد کنید.' });
      return null;
    }
    const user = await resolveRequestUser(req);
    if (!user) {
      res.status(401).json({ ok: false, error: 'نشست کاربری نامعتبر است. لطفاً وارد شوید.' });
      return null;
    }
    if (user.role !== 'admin' && !user.permissions?.canManageUsers) {
      res.status(403).json({ ok: false, error: 'دسترسی مدیریت کاربران فقط برای مدیر کل مجاز است.' });
      return null;
    }
    return user;
  }

  // ==================== 6.7 PostgreSQL SQL-Only Backup & Restore ====================
  app.get('/api/backup/sql', async (req, res) => {
    try {
      const status = await pgEngine.getAuthStatus();
      let actingUser = null;
      if (status.hasUsers) {
        actingUser = await resolveRequestUser(req);
        if (!actingUser) {
          res.status(401).json({ ok: false, error: 'لطفاً ابتدا وارد حساب کاربری خود شوید.' });
          return;
        }
        if (actingUser.role !== 'admin' && !actingUser.permissions?.canManageBackupAndYearEnd) {
          res.status(403).json({ ok: false, error: 'شما مجوز دریافت بکاپ PostgreSQL را ندارید.' });
          return;
        }
      }

      const sqlDump = await pgEngine.generateSqlBackup();
      const dateTag = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'application/sql; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="hesabdari_meh_pg_${dateTag}.sql"`);

      await pgEngine.appendAuditLog({
        userId: actingUser?.id || 'system',
        username: actingUser?.username || 'system',
        fullName: actingUser?.fullName || 'مدیر سیستم',
        role: actingUser?.role || 'admin',
        actionType: 'backup',
        module: 'settings',
        entityLabel: `بکاپ PostgreSQL (.sql)`,
        details: `دانلود فایل پشتیبان PostgreSQL به حجم ${(Buffer.byteLength(sqlDump, 'utf8') / 1024).toFixed(1)} KB`,
      });

      res.send(sqlDump);
    } catch (err) {
      console.error('[PostgreSQL SQL Backup] Error:', err);
      res.status(500).json({ ok: false, error: 'خطا در تولید فایل پشتیبان PostgreSQL.' });
    }
  });

  app.post('/api/backup/sql-restore', async (req, res) => {
    try {
      const status = await pgEngine.getAuthStatus();
      let actingUser = null;
      if (status.hasUsers) {
        actingUser = await resolveRequestUser(req);
        if (!actingUser) {
          res.status(401).json({ ok: false, error: 'لطفاً ابتدا وارد حساب کاربری خود شوید.' });
          return;
        }
        if (actingUser.role !== 'admin' && !actingUser.permissions?.canManageBackupAndYearEnd) {
          res.status(403).json({ ok: false, error: 'شما مجوز بازیابی فایل SQL را ندارید.' });
          return;
        }
      }

      const sqlContent = String(req.body?.sql || '');
      if (!sqlContent.trim()) {
        res.status(400).json({ ok: false, error: 'محتوای فایل .sql ارسال نشده است.' });
        return;
      }

      const senderClientId = String(req.headers['x-client-id'] || 'sql_restore_client');
      const result = await pgEngine.restoreFromSqlDump(sqlContent, senderClientId);
      broadcastDatabaseUpdate(result.data, senderClientId, { seqId: result.seqId });

      await pgEngine.appendAuditLog({
        userId: actingUser?.id || 'system',
        username: actingUser?.username || 'system',
        fullName: actingUser?.fullName || 'مدیر سیستم',
        role: actingUser?.role || 'admin',
        actionType: 'restore',
        module: 'settings',
        entityLabel: 'بازیابی فایل PostgreSQL (.sql)',
        details: `بازیابی کامل پایگاه‌داده از فایل SQL (نسخه جدید v${result.version})`,
      });

      res.json({
        ok: true,
        version: result.version,
        seqId: result.seqId,
        data: result.data,
      });
    } catch (err) {
      console.error('[PostgreSQL SQL Restore] Error:', err);
      res.status(400).json({ ok: false, error: err?.message || 'فایل SQL نامعتبر است.' });
    }
  });

  // ==================== 6.8 Multi-User Encrypted Authentication & RBAC ====================
  app.get('/api/auth/status', async (req, res) => {
    try {
      const status = await pgEngine.getAuthStatus();
      let user = status.hasUsers ? await resolveRequestUser(req) : null;
      let restoredToken = null;

      // Only restore persisted HttpOnly cookie session for Mobile/PWA requests with trusted origin
      const allowPersistRestore = String(req.query?.persist || '') === '1';
      if (status.hasUsers && !user && allowPersistRestore && isOriginTrustedForCookie(req)) {
        const cookieToken = extractPwaSessionCookie(req);
        if (cookieToken && !cookieToken.startsWith('meh_live_')) {
          const cookieUser = await pgEngine.verifySessionToken(cookieToken);
          if (cookieUser) {
            user = cookieUser;
            restoredToken = cookieToken;
          } else {
            clearPwaSessionCookie(req, res);
          }
        }
      }

      res.json({
        ok: true,
        hasUsers: status.hasUsers,
        userCount: status.userCount,
        user,
        ...(restoredToken ? { token: restoredToken, restoredFromCookie: true } : {}),
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || 'خطا در بررسی وضعیت کاربران' });
    }
  });

  app.post('/api/auth/bootstrap-admin', async (req, res) => {
    try {
      const { username, fullName, password, persistSession } = req.body || {};
      const shouldPersist = Boolean(persistSession);
      const result = await pgEngine.bootstrapAdmin({ username, fullName, password });
      let sessionToken = result.token;
      if (shouldPersist) {
        await pgEngine.revokeSessionToken(result.token);
        sessionToken = await pgEngine.createSessionForUser(result.user.id, 30);
        setPwaSessionCookie(req, res, sessionToken);
      } else {
        clearPwaSessionCookie(req, res);
      }
      await pgEngine.appendAuditLog({
        userId: result.user.id,
        username: result.user.username,
        fullName: result.user.fullName,
        role: result.user.role,
        actionType: 'user_manage',
        module: 'users_audit',
        entityLabel: `تعریف مدیر کل (${result.user.username})`,
        details: 'فعال‌سازی سیستم احراز هویت رمزنگاری‌شده و تعریف مدیر کل اولیه',
      });
      res.status(201).json({ ok: true, token: sessionToken, user: result.user });
    } catch (err) {
      res.status(err?.statusCode || 400).json({ ok: false, error: err?.message || 'خطا در ایجاد مدیر کل' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const username = String(req.body?.username || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      const shouldPersist = Boolean(req.body?.persistSession);
      const rateKey = `${req.ip || 'local'}:${username}`;
      if (!checkLoginRateLimit(rateKey).allowed) {
        res.status(429).json({
          ok: false,
          error: 'تعداد تلاش‌های ناموفق بیش از حد مجاز است. لطفاً دقایقی دیگر تلاش کنید.',
        });
        return;
      }

      const authRes = await pgEngine.authenticateUser({
        username,
        password,
        persistSession: shouldPersist,
      });
      if (!authRes) {
        recordFailedLogin(rateKey);
        res.status(401).json({ ok: false, error: 'نام کاربری یا رمز عبور نادرست است.' });
        return;
      }

      if (shouldPersist) {
        setPwaSessionCookie(req, res, authRes.token);
      } else {
        clearPwaSessionCookie(req, res);
      }

      clearFailedLogin(rateKey);
      await pgEngine.appendAuditLog({
        userId: authRes.user.id,
        username: authRes.user.username,
        fullName: authRes.user.fullName,
        role: authRes.user.role,
        actionType: 'login',
        module: 'users_audit',
        entityLabel: `ورود کاربر ${authRes.user.fullName}`,
        details: `ورود موفق با نام کاربری ${authRes.user.username}${shouldPersist ? ' (نشست ماندگار موبایل/PWA)' : ' (نشست موقت دسکتاپ)'}`,
      });

      res.json({ ok: true, token: authRes.token, user: authRes.user });
    } catch (err) {
      res.status(500).json({ ok: false, error: 'خطا در ورود به سامانه' });
    }
  });

  app.post('/api/auth/logout', async (req, res) => {
    try {
      const bearerToken = extractBearerToken(req);
      const cookieToken = isOriginTrustedForCookie(req) ? extractPwaSessionCookie(req) : '';
      const tokensToRevoke = Array.from(new Set([bearerToken, cookieToken].filter(Boolean)));
      let user = null;
      for (const tok of tokensToRevoke) {
        if (!user) {
          user = await pgEngine.verifySessionToken(tok);
        }
        await pgEngine.revokeSessionToken(tok);
      }
      clearPwaSessionCookie(req, res);
      if (user) {
        await pgEngine.appendAuditLog({
          userId: user.id,
          username: user.username,
          fullName: user.fullName,
          role: user.role,
          actionType: 'logout',
          module: 'users_audit',
          entityLabel: `خروج کاربر ${user.fullName}`,
          details: 'خروج امن از حساب کاربری و ابطال نشست',
        });
      }
      res.json({ ok: true });
    } catch {
      clearPwaSessionCookie(req, res);
      res.json({ ok: true });
    }
  });

  app.get('/api/auth/me', async (req, res) => {
    try {
      const user = await resolveRequestUser(req);
      if (!user) {
        res.status(401).json({ ok: false, error: 'نشست منقضی یا نامعتبر است.' });
        return;
      }
      res.json({ ok: true, user });
    } catch {
      res.status(500).json({ ok: false, error: 'خطا در بررسی نشست کاربر' });
    }
  });

  app.get('/api/users', async (req, res) => {
    try {
      const admin = await requireAdminOrUserManager(req, res);
      if (!admin) return;
      const users = await pgEngine.listUsers();
      res.json({ ok: true, users });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || 'خطا در دریافت لیست کاربران' });
    }
  });

  app.post('/api/users', async (req, res) => {
    try {
      const admin = await requireAdminOrUserManager(req, res);
      if (!admin) return;
      const created = await pgEngine.createUser(req.body || {});
      await pgEngine.appendAuditLog({
        userId: admin.id,
        username: admin.username,
        fullName: admin.fullName,
        role: admin.role,
        actionType: 'user_manage',
        module: 'users_audit',
        entityLabel: `تعریف کاربر ${created.fullName} (${created.username})`,
        details: `ایجاد کاربر با نقش ${created.role} | ثبت:${created.permissions.canCreate ? '✓' : '✗'} ویرایش:${created.permissions.canEdit ? '✓' : '✗'} حذف:${created.permissions.canDelete ? '✓' : '✗'}`,
      });
      res.status(201).json({ ok: true, user: created });
    } catch (err) {
      res.status(400).json({ ok: false, error: err?.message || 'خطا در ثبت کاربر جدید' });
    }
  });

  app.put('/api/users/:id', async (req, res) => {
    try {
      const admin = await requireAdminOrUserManager(req, res);
      if (!admin) return;
      const updated = await pgEngine.updateUser(req.params.id, req.body || {});
      await pgEngine.appendAuditLog({
        userId: admin.id,
        username: admin.username,
        fullName: admin.fullName,
        role: admin.role,
        actionType: 'user_manage',
        module: 'users_audit',
        entityLabel: `ویرایش کاربر ${updated.fullName} (${updated.username})`,
        details: `تغییر اطلاعات/دسترسی کاربر | نقش: ${updated.role} | وضعیت: ${updated.isActive ? 'فعال' : 'غیرفعال'}`,
      });
      res.json({ ok: true, user: updated });
    } catch (err) {
      res.status(400).json({ ok: false, error: err?.message || 'خطا در ویرایش کاربر' });
    }
  });

  app.delete('/api/users/:id', async (req, res) => {
    try {
      const admin = await requireAdminOrUserManager(req, res);
      if (!admin) return;
      await pgEngine.deleteUser(req.params.id, admin.id);
      await pgEngine.appendAuditLog({
        userId: admin.id,
        username: admin.username,
        fullName: admin.fullName,
        role: admin.role,
        actionType: 'delete',
        module: 'users_audit',
        entityLabel: `حذف کاربر ${req.params.id}`,
        details: 'حذف حساب کاربری و ابطال نشست‌های مرتبط',
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ ok: false, error: err?.message || 'خطا در حذف کاربر' });
    }
  });

  app.get('/api/audit-logs', async (req, res) => {
    try {
      const status = await pgEngine.getAuthStatus();
      if (status.hasUsers) {
        const user = await resolveRequestUser(req);
        if (!user) {
          res.status(401).json({ ok: false, error: 'نشست کاربری نامعتبر است.' });
          return;
        }
        if (user.role !== 'admin' && !user.permissions?.canManageUsers) {
          res.status(403).json({ ok: false, error: 'مشاهده گزارش عملکرد کل کاربران فقط برای مدیر مجاز است.' });
          return;
        }
      }
      const logs = await pgEngine.listAuditLogs({
        userId: req.query.userId,
        actionType: req.query.actionType,
        module: req.query.module,
        search: req.query.search,
        limit: req.query.limit || 250,
      });
      res.json({ ok: true, logs });
    } catch (err) {
      res.status(500).json({ ok: false, error: err?.message || 'خطا در دریافت گزارش عملکرد کاربران' });
    }
  });

  app.post('/api/audit-logs', async (req, res) => {
    try {
      const status = await pgEngine.getAuthStatus();
      const verifiedUser = await resolveRequestUser(req);
      if (status.hasUsers && !verifiedUser) {
        res.status(401).json({ ok: false, error: 'نشست کاربری نامعتبر است.' });
        return;
      }
      const { actionType, module: mod, entityLabel, details, shamsiDate, shamsiTime } = req.body || {};
      const entry = await pgEngine.appendAuditLog({
        userId: verifiedUser?.id || 'system',
        username: verifiedUser?.username || 'system',
        fullName: verifiedUser?.fullName || 'مدیر سیستم',
        role: verifiedUser?.role || 'admin',
        actionType: actionType || 'update',
        module: mod || 'dashboard',
        entityLabel: entityLabel || 'عملیات سیستمی',
        details: details || '',
        shamsiDate,
        shamsiTime,
      });
      res.status(201).json({ ok: true, entry });
    } catch (err) {
      res.status(400).json({ ok: false, error: err?.message || 'خطا در ثبت گزارش عملکرد' });
    }
  });

  // ==================== 6.9 Secure API Proxy Gateway (/api/proxy/* & /api/v1/*) ====================
  mountApiProxyGateway(app, {
    pgEngine,
    resolveRequestUser,
    requireAdmin: requireAdminOnly,
  });

  // ==================== 6.10 Internal Authenticated Chat Gateway (/api/chat/*) ====================
  mountChatGateway(app, {
    pgEngine,
    requireAuthenticatedUser,
    broadcastChatEvent,
  });

  // 7. Windows Client & Server Downloads
  const handleWindowsDownload = async (req, res) => {
    try {
      const host = req.get('host') || `localhost:${port}`;
      const protocol = req.protocol === 'https' || req.get('x-forwarded-proto') === 'https' ? 'https' : 'http';
      const serverUrl = `${protocol}://${host}`;
      const zip = new JSZip();

      const launcherContent = `@echo off
chcp 65001 >nul
title حسابداری مِه - نسخه کلاینت ویندوز
cls
echo ===================================================================
echo             سامانه جامع حسابداری و مالی مِه
echo ===================================================================
echo در حال اجرای نسخه اختصاصی و سبک ویندوز...
echo آدرس سرور: ${serverUrl}
echo ===================================================================

set "SERVER_TARGET_URL=${serverUrl}"
if not "%~1"=="" set "SERVER_TARGET_URL=%~1"

if exist "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" (
    start "" "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" --app="%SERVER_TARGET_URL%" --window-size=1366,768 --user-data-dir="%LOCALAPPDATA%\\HesabdariMehClient"
    exit /b 0
)

if exist "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe" (
    start "" "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe" --app="%SERVER_TARGET_URL%" --window-size=1366,768 --user-data-dir="%LOCALAPPDATA%\\HesabdariMehClient"
    exit /b 0
)

if exist "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" (
    start "" "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" --app="%SERVER_TARGET_URL%" --window-size=1366,768 --user-data-dir="%LOCALAPPDATA%\\HesabdariMehClient"
    exit /b 0
)

if exist "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe" (
    start "" "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe" --app="%SERVER_TARGET_URL%" --window-size=1366,768 --user-data-dir="%LOCALAPPDATA%\\HesabdariMehClient"
    exit /b 0
)

start "" "%SERVER_TARGET_URL%"
exit /b 0
`;
      zip.file('اجرای_حسابداری_مه.cmd', launcherContent);
      zip.file('Hesabdari-Meh-Launcher.bat', launcherContent);

      const shortcutContent = `Set oWS = WScript.CreateObject("WScript.Shell")
sLinkFile = oWS.SpecialFolders("Desktop") & "\\حسابداری مِه.lnk"
Set oLink = oWS.CreateShortcut(sLinkFile)
sCurrentDir = oWS.CurrentDirectory
oLink.TargetPath = sCurrentDir & "\\اجرای_حسابداری_مه.cmd"
oLink.WorkingDirectory = sCurrentDir
oLink.Description = "نرم افزار حسابداری مِه - کلاینت ویندوز"
oLink.WindowStyle = 7
oLink.Save
WScript.Echo "میانبر حسابداری مِه با موفقیت روی دسکتاپ ویندوز ایجاد شد."
`;
      zip.file('ایجاد_میانبر_روی_دسکتاپ.vbs', shortcutContent);

      const instructions = `===================================================================
      راهنمای اجرای سریع کلاینت ویندوز - سامانه حسابداری مِه
===================================================================

آدرس اتصال متمرکز سرور PostgreSQL:
${serverUrl}
===================================================================
`;

      const baseExePath = path.join(appRoot, 'windows_setup', 'Hesabdari-Meh-Client-Base.exe');
      if (fs.existsSync(baseExePath)) {
        try {
          const rawExe = fs.readFileSync(baseExePath);
          const startMarker = '###HESABDARI_MEH_SERVER_URL_START###';
          const endMarker = '###HESABDARI_MEH_SERVER_URL_END###';
          const markerIndex = rawExe.indexOf(Buffer.from(startMarker, 'utf-8'));
          let finalExe = rawExe;
          if (markerIndex !== -1) {
            const newPayload = `${startMarker}${serverUrl}${endMarker}`;
            finalExe = Buffer.from(rawExe);
            finalExe.fill(0, markerIndex, markerIndex + 2048);
            finalExe.write(newPayload, markerIndex, 'utf-8');
          }
          zip.file('Hesabdari-Meh-Client.exe', finalExe);
          zip.file('حسابداری_مِه.exe', finalExe);
        } catch (e) {
          console.error('[Server Download] Error patching exe for zip:', e);
        }
      }

      zip.file('راهنمای_استفاده_کلاینت.txt', instructions);

      const winSetupDir = path.join(appRoot, 'windows_setup');
      if (fs.existsSync(winSetupDir)) {
        const folder = zip.folder('windows_setup');
        if (folder) addFolderToZip(folder, winSetupDir);
      }

      const zipBuffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 9 },
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="Hesabdari-Meh-Windows-Client.zip"');
      res.setHeader('Content-Length', zipBuffer.length);
      res.send(zipBuffer);
    } catch (err) {
      console.error('[Server Download] Error:', err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Failed to create windows download bundle' });
      }
    }
  };

  const handleExeDownload = (req, res) => {
    try {
      const host = req.get('host') || `localhost:${port}`;
      const protocol = req.protocol === 'https' || req.get('x-forwarded-proto') === 'https' ? 'https' : 'http';
      const serverUrl = `${protocol}://${host}`;

      const baseExePath = path.join(appRoot, 'windows_setup', 'Hesabdari-Meh-Client-Base.exe');
      if (!fs.existsSync(baseExePath)) {
        return res.status(404).send('Base executable template not found.');
      }

      const rawExe = fs.readFileSync(baseExePath);
      const startMarker = '###HESABDARI_MEH_SERVER_URL_START###';
      const endMarker = '###HESABDARI_MEH_SERVER_URL_END###';
      const markerIndex = rawExe.indexOf(Buffer.from(startMarker, 'utf-8'));
      let finalExe = rawExe;
      if (markerIndex !== -1) {
        const newPayload = `${startMarker}${serverUrl}${endMarker}`;
        finalExe = Buffer.from(rawExe);
        finalExe.fill(0, markerIndex, markerIndex + 2048);
        finalExe.write(newPayload, markerIndex, 'utf-8');
      }

      res.setHeader('Content-Type', 'application/vnd.microsoft.portable-executable');
      res.setHeader('Content-Disposition', 'attachment; filename="Hesabdari-Meh-Client.exe"');
      res.setHeader('Content-Length', finalExe.length);
      res.send(finalExe);
    } catch (err) {
      console.error('[Server EXE Download] Error:', err);
      res.status(500).send('Failed to serve exe');
    }
  };

  const handleServerBundleDownload = (req, res) => {
    try {
      const serverZipPath = path.join(appRoot, 'public', 'downloads', 'Hesabdari-Meh-Standalone-Server.zip');
      if (fs.existsSync(serverZipPath)) {
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', 'attachment; filename="Hesabdari-Meh-Standalone-Server.zip"');
        return res.sendFile(serverZipPath);
      }
      res.status(404).send('Standalone server package not found. Run package script first.');
    } catch (err) {
      console.error('[Server Bundle Download] Error:', err);
      res.status(500).send('Failed to serve server bundle');
    }
  };

  app.get('/download/windows', handleWindowsDownload);
  app.get('/download/client', handleWindowsDownload);
  app.get('/api/download/windows-client', handleWindowsDownload);
  app.get('/api/download/windows', handleWindowsDownload);
  app.get('/download/exe', handleExeDownload);
  app.get('/download/client.exe', handleExeDownload);
  app.get('/api/download/exe', handleExeDownload);
  app.get('/download/server', handleServerBundleDownload);
  app.get('/download/server.zip', handleServerBundleDownload);
  app.get('/api/download/server', handleServerBundleDownload);

  return {
    pgEngine,
    broadcastDatabaseUpdate,
    getLanUrls: () => getLanUrls(port),
  };
}

module.exports = {
  setupAccountingServerCore,
  getLanUrls,
};
